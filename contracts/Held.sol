// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {CheckpointsConfidential} from "@openzeppelin/confidential-contracts/utils/structs/CheckpointsConfidential.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

/// @title Held: the shares of one private company.
/// @notice Everybody can check that the shares add up and that a dividend is fully paid for.
///         Nobody outside can learn who owns how much.
///
/// Who can read a number:
///  - a holding, a payout or a transfer: the holder it belongs to, and the founder, who keeps the register;
///  - a yes or no proof: the holder who made it and the one reader they chose, not even the founder;
///  - everything the founder can read: an auditor, for as long as the founder allows it. That permission
///    is a time limited delegation in Zama's access list (see README), so this contract never grants it.
///
/// What is public: the fixed number of shares, the holders' addresses, when things happen, one bit saying
/// the shares add up, and one bit per dividend saying it is fully funded.
///
/// Nothing here reverts because of a secret. A transfer that is too large moves zero, and looks the same.
contract Held is ERC7984, ReentrancyGuardTransient {
    using CheckpointsConfidential for CheckpointsConfidential.TraceEuint64;

    enum Status { Waiting, Done, Refused, Cancelled }

    struct Dividend {
        uint40 at;
        uint16 paid; // holders already paid
        euint64 rate; // money units for one share, zero if the dividend was not funded
        euint64 cost; // rate times every share held by investors at that moment
        ebool funded; // public
    }
    struct Request {
        address from;
        address to;
        uint40 at;
        Status status;
        euint64 amount;
        euint64 moved; // what really moved once approved
    }
    struct Proof {
        address holder;
        address reader;
        uint40 at;
        euint64 atLeast; // hundredths of a percent, encrypted because a chosen threshold is itself a hint
        ebool answer;
    }

    /// @dev Keeps shares * 10,000 and shares * rate inside 64 bits.
    uint64 public constant MAX_SHARES = 1e9;
    /// @dev All holdings are added up in one encrypted sum, which takes at most 60 numbers.
    uint256 public constant MAX_HOLDERS = 50;
    /// @dev Fewer people than this behind a public total would give someone away.
    uint256 public constant MIN_CROWD = 3;

    address public founder;
    IERC7984 public money;
    uint64 public totalShares;
    string private _companyName;

    address[] private _holders;
    mapping(address holder => uint256) public serial; // certificate number, from 1
    mapping(address holder => CheckpointsConfidential.TraceEuint64) private _history;

    Dividend[] private _dividends;
    mapping(uint256 id => mapping(address holder => bool)) public isPaid;
    mapping(uint256 id => mapping(address holder => euint64)) private _payout;
    euint64 private _reserved; // money set aside for holders who were not paid yet

    Request[] private _requests;
    Proof[] private _proofs;

    ebool public addsUp; // public
    uint40 public addsUpAt;
    euint64 public issued; // public once the founder shows it, zero handle before that
    uint40 public issuedAt;
    uint256 private _round; // how many times the number issued was shown
    uint256 public crowd; // different people given shares since the founder last showed the number issued
    mapping(address holder => uint256) private _countedIn;

    bool transient private _moving;

    event Founded(address indexed founder, string name, uint64 totalShares);
    event CertificateOpened(address indexed holder, uint256 serial);
    event SharesGiven(address indexed holder, euint64 amount);
    event TransferAsked(uint256 indexed id, address indexed from, address indexed to);
    event TransferSettled(uint256 indexed id, Status status);
    event DividendDeclared(uint256 indexed id, ebool funded);
    event DividendPaid(uint256 indexed id, address indexed holder);
    event ProofMade(uint256 indexed id, address indexed holder, address indexed reader);
    event IssuedShown(euint64 issued);

    error AlreadySetUp();
    error BadSetup();
    error OnlyFounder();
    error OnlyHolder();
    error NeedsApproval();
    error BadList();
    error BadAddress();
    error TooManyHolders();
    error NoSuchThing();
    error NotOnTheList(address who);
    error AlreadySettled();
    error CrowdTooSmall();

    modifier onlyFounder() {
        if (msg.sender != founder) revert OnlyFounder();
        _;
    }

    /// @dev Locks the template. Real companies are light copies made by HeldRegistry.
    constructor() ERC7984("", "", "") { founder = address(this); }

    /// @notice Called once by the registry, in the same transaction that creates the copy.
    function setUp(address founder_, string calldata name_, uint64 totalShares_, IERC7984 money_) external {
        if (founder != address(0)) revert AlreadySetUp();
        uint256 len = bytes(name_).length;
        if (founder_ == address(0) || len == 0 || len > 60 || totalShares_ == 0 || totalShares_ > MAX_SHARES) revert BadSetup();
        FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig());
        founder = founder_;
        _companyName = name_;
        totalShares = totalShares_;
        money = money_;
        // The only mint there will ever be. Every later movement conserves this number.
        _moving = true;
        _mint(address(this), FHE.asEuint64(totalShares_));
        _moving = false;
        _recount();
        emit Founded(founder_, name_, totalShares_);
    }

    // ---------------------------------------------------------------- the founder

    /// @notice Give shares from the company's unissued pile. Asking for more than is left gives zero.
    function give(address[] calldata to, externalEuint64[] calldata amounts, bytes calldata proof) external onlyFounder {
        uint256 n = to.length;
        if (n == 0 || n != amounts.length) revert BadList();
        for (uint256 i; i < n; ++i) {
            _open(to[i]);
            if (_countedIn[to[i]] != _round + 1) { _countedIn[to[i]] = _round + 1; ++crowd; }
            emit SharesGiven(to[i], _move(address(this), to[i], FHE.fromExternal(amounts[i], proof)));
        }
        _recount();
    }

    /// @notice Say yes or no to a transfer one holder asked for.
    function settle(uint256 id, bool yes) external onlyFounder {
        Request storage r = _waiting(id);
        r.status = yes ? Status.Done : Status.Refused;
        if (yes) {
            _open(r.to);
            r.moved = _move(r.from, r.to, r.amount);
            _recount();
        }
        emit TransferSettled(id, r.status);
    }

    /// @notice Pay every holder the same amount for each share. The amount is encrypted. The contract works out
    ///         the exact cost and takes that from the founder, so there is never a rounding gap.
    /// @dev Needs `money.setOperator(held, until)` first. If the founder cannot cover it, nothing moves, the
    ///      rate becomes zero for everyone, and the public funded bit says no.
    function declareDividend(externalEuint64 ratePerShare, bytes calldata proof) external onlyFounder nonReentrant {
        if (_holders.length == 0) revert BadList();
        // Capped so that rate * shares can never wrap around 64 bits.
        euint64 rate = FHE.min(FHE.fromExternal(ratePerShare, proof), type(uint64).max / totalShares);
        euint64 cost = FHE.mul(_inHands(), rate);
        FHE.allowTransient(cost, address(money));
        euint64 arrived = money.confidentialTransferFrom(msg.sender, address(this), cost);
        ebool funded = FHE.ge(arrived, cost);
        rate = FHE.select(funded, rate, FHE.asEuint64(0));
        _reserved = FHE.add(_reserved, FHE.select(funded, cost, FHE.asEuint64(0)));
        FHE.allowThis(_reserved);
        _keep(rate, founder);
        _keep(cost, founder);
        FHE.allowThis(funded);
        FHE.makePubliclyDecryptable(funded);
        _dividends.push(Dividend(uint40(block.timestamp), 0, rate, cost, funded));
        emit DividendDeclared(_dividends.length, funded);
    }

    /// @notice Show everyone how many shares are in investors' hands. Only allowed when at least three
    ///         different people were given shares since the last time, so the change hides each of them.
    function showIssued() external onlyFounder {
        if (crowd < MIN_CROWD) revert CrowdTooSmall();
        issued = _inHands();
        issuedAt = uint40(block.timestamp);
        FHE.allowThis(issued);
        FHE.makePubliclyDecryptable(issued);
        crowd = 0;
        ++_round;
        emit IssuedShown(issued);
    }

    /// @notice Anything in this contract that is not set aside for holders goes back to the founder.
    function returnExtra() external onlyFounder nonReentrant {
        euint64 extra = FHE.sub(money.confidentialBalanceOf(address(this)), _reserved);
        FHE.allowTransient(extra, address(money));
        money.confidentialTransfer(founder, extra);
    }

    // ---------------------------------------------------------------- holders

    /// @notice Ask the founder to move some of your shares to someone. Nothing moves until they agree.
    function askTransfer(address to, externalEuint64 amount, bytes calldata proof) external returns (uint256 id) {
        if (serial[msg.sender] == 0) revert OnlyHolder();
        if (to == address(0) || to == address(this) || to == msg.sender) revert BadAddress();
        euint64 asked = FHE.fromExternal(amount, proof);
        _keep(asked, msg.sender);
        FHE.allow(asked, founder);
        _requests.push(Request(msg.sender, to, uint40(block.timestamp), Status.Waiting, asked, euint64.wrap(0)));
        id = _requests.length;
        emit TransferAsked(id, msg.sender, to);
    }

    function cancelTransfer(uint256 id) external {
        Request storage r = _waiting(id);
        if (msg.sender != r.from) revert OnlyHolder();
        r.status = Status.Cancelled;
        emit TransferSettled(id, Status.Cancelled);
    }

    /// @notice Pay a dividend out to these holders. Anyone may send this, and the money only ever goes to the
    ///         holder. So the founder can pay everyone at once and nobody has to show up to be paid.
    /// @dev Holders already paid are skipped instead of refused, so a stranger cannot block a batch.
    function collect(uint256 id, address[] calldata who) external nonReentrant {
        Dividend storage d = _dividendAt(id);
        uint16 paid = d.paid;
        for (uint256 i; i < who.length; ++i) {
            address h = who[i];
            if (isPaid[id][h]) continue;
            euint64 shares = sharesAt(id, h);
            // Joining after the dividend was declared is public, so refusing here gives nothing away.
            if (!FHE.isInitialized(shares)) revert NotOnTheList(h);
            isPaid[id][h] = true;
            ++paid;
            euint64 payout = FHE.mul(shares, d.rate);
            _keep(payout, h);
            FHE.allow(payout, founder);
            _payout[id][h] = payout;
            _reserved = FHE.sub(_reserved, payout);
            FHE.allowTransient(payout, address(money));
            money.confidentialTransfer(h, payout);
            emit DividendPaid(id, h);
        }
        FHE.allowThis(_reserved);
        d.paid = paid;
    }

    /// @notice Prove to one reader that you own at least some part of the shares in investors' hands.
    ///         They learn the question and a yes or a no. Nobody else learns either.
    function prove(address reader, externalEuint64 atLeast, bytes calldata proof) external returns (uint256 id) {
        if (serial[msg.sender] == 0) revert OnlyHolder();
        if (reader == address(0) || reader == address(this) || reader == msg.sender) revert BadAddress();
        euint64 part = FHE.min(FHE.fromExternal(atLeast, proof), 10_000);
        euint64 mine = confidentialBalanceOf(msg.sender);
        ebool answer = FHE.and(FHE.ge(FHE.mul(mine, 10_000), FHE.mul(_inHands(), part)), FHE.gt(mine, 0));
        _keep(part, msg.sender);
        FHE.allow(part, reader);
        FHE.allowThis(answer);
        FHE.allow(answer, msg.sender);
        FHE.allow(answer, reader);
        _proofs.push(Proof(msg.sender, reader, uint40(block.timestamp), part, answer));
        id = _proofs.length;
        emit ProofMade(id, msg.sender, reader);
    }

    // ---------------------------------------------------------------- reading

    function name() public view override returns (string memory) { return _companyName; }
    function symbol() public pure override returns (string memory) { return "HELD"; }
    /// @notice Whole shares only.
    function decimals() public pure override returns (uint8) { return 0; }

    /// @notice The whole register in one read: every holder, their encrypted holding, and the unissued pile.
    function register() external view returns (address[] memory holders, euint64[] memory holdings, euint64 unissued) {
        holders = _holders;
        holdings = new euint64[](holders.length);
        for (uint256 i; i < holders.length; ++i) holdings[i] = confidentialBalanceOf(holders[i]);
        unissued = confidentialBalanceOf(address(this));
    }
    /// @notice What a holder had at the moment a dividend was declared. Empty if they joined later.
    function sharesAt(uint256 id, address holder) public view returns (euint64) {
        if (id == 0 || id > _dividends.length) revert NoSuchThing();
        return _history[holder].upperLookupRecent(id - 1);
    }
    function payoutOf(uint256 id, address holder) external view returns (euint64) { return _payout[id][holder]; }
    function dividends() external view returns (Dividend[] memory) { return _dividends; }
    function requests() external view returns (Request[] memory) { return _requests; }
    function proofs() external view returns (Proof[] memory) { return _proofs; }

    // ---------------------------------------------------------------- inside

    /// @dev Every ERC-7984 transfer ends here. Shares only move through the functions above, so a holder
    ///      cannot sidestep the founder's approval with the token's own transfer calls.
    function _update(address from, address to, euint64 amount) internal override returns (euint64 moved) {
        if (!_moving) revert NeedsApproval();
        moved = super._update(from, to, amount);
        FHE.allow(moved, founder);
        if (from != address(0)) _remember(from);
        _remember(to);
    }

    /// @dev Files the new holding under the number of dividends so far. A dividend declared later looks up the
    ///      last entry filed before it, so buying afterwards earns nothing and selling afterwards loses nothing.
    function _remember(address who) private {
        euint64 now_ = confidentialBalanceOf(who);
        FHE.allow(now_, founder);
        if (who != address(this)) _history[who].push(_dividends.length, now_);
    }

    function _move(address from, address to, euint64 amount) private returns (euint64 moved) {
        _moving = true;
        moved = _transfer(from, to, amount);
        _moving = false;
    }

    /// @dev People stay on the list after selling everything, so leaving is not visible.
    function _open(address who) private {
        if (who == address(0) || who == address(this)) revert BadAddress();
        if (serial[who] != 0) return;
        if (_holders.length == MAX_HOLDERS) revert TooManyHolders();
        _holders.push(who);
        serial[who] = _holders.length;
        emit CertificateOpened(who, _holders.length);
    }

    /// @dev Adds up every holding under encryption and publishes one bit: equal to the fixed total, or not.
    function _recount() private {
        uint256 n = _holders.length;
        euint64[] memory all = new euint64[](n + 1);
        for (uint256 i; i < n; ++i) all[i] = confidentialBalanceOf(_holders[i]);
        all[n] = confidentialBalanceOf(address(this));
        addsUp = FHE.eq(FHE.sum(all), totalShares);
        addsUpAt = uint40(block.timestamp);
        FHE.allowThis(addsUp);
        FHE.makePubliclyDecryptable(addsUp);
    }

    function _inHands() private returns (euint64) {
        return FHE.sub(FHE.asEuint64(totalShares), confidentialBalanceOf(address(this)));
    }
    function _dividendAt(uint256 id) private view returns (Dividend storage) {
        if (id == 0 || id > _dividends.length) revert NoSuchThing();
        return _dividends[id - 1];
    }
    function _waiting(uint256 id) private view returns (Request storage r) {
        if (id == 0 || id > _requests.length) revert NoSuchThing();
        r = _requests[id - 1];
        if (r.status != Status.Waiting) revert AlreadySettled();
    }
    function _keep(euint64 x, address who) private { FHE.allowThis(x); FHE.allow(x, who); }
}
