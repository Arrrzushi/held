// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @notice Free money for the local chain and tests. On BSC testnet, use Zama's cUSDCMock instead.
contract PracticeMoney is ZamaBscConfig, ERC7984 {
    constructor() ERC7984("Practice money", "cPRACTICE", "") {}
    function take(address to, uint64 amount) external { _mint(to, FHE.asEuint64(amount)); }
}
