// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Donation {
    address public owner;
    mapping(string => uint256) public totalPerCause;
    mapping(uint256 => DonationEntry) public donations;
    mapping(address => mapping(bytes32 => bool)) public hasBadge;
    uint256 public donationCount;

    struct DonationEntry {
        address donor;
        string cause;
        uint256 amount;
        uint256 timestamp;
    }

    event DonationReceived(
        uint256 indexed id,
        address indexed donor,
        string cause,
        uint256 amount,
        uint256 timestamp
    );

    event BadgeMinted(address indexed donor, string cause);

    constructor() {
        owner = msg.sender;
    }

    function donate(string memory _cause, uint256 _amount) external {
        require(_amount > 0, "Amount must be > 0");
        require(bytes(_cause).length > 0, "Cause cannot be empty");

        totalPerCause[_cause] += _amount;
        donations[donationCount] = DonationEntry(msg.sender, _cause, _amount, block.timestamp);
        emit DonationReceived(donationCount, msg.sender, _cause, _amount, block.timestamp);
        donationCount++;

        bytes32 causeHash = keccak256(bytes(_cause));
        if (!hasBadge[msg.sender][causeHash]) {
            hasBadge[msg.sender][causeHash] = true;
            emit BadgeMinted(msg.sender, _cause);
        }
    }

    function withdraw() external {
        require(msg.sender == owner, "Only owner");
        payable(owner).transfer(address(this).balance);
    }
}
