// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Held} from "./Held.sol";

/// @notice Sets up a company in one transaction. The registry has no power over a company afterwards.
contract HeldRegistry {
    address public immutable template;
    /// @notice The private money dividends are paid in.
    IERC7984 public immutable money;
    address[] public companies;

    event CompanyFounded(address indexed company, address indexed founder, string name);

    constructor(IERC7984 money_) {
        money = money_;
        template = address(new Held());
    }

    function found(string calldata name, uint64 totalShares) external returns (address company) {
        company = Clones.clone(template);
        companies.push(company);
        Held(company).setUp(msg.sender, name, totalShares, money);
        emit CompanyFounded(company, msg.sender, name);
    }

    function count() external view returns (uint256) { return companies.length; }
}
