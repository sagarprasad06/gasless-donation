require('dotenv').config()
require('@nomicfoundation/hardhat-toolbox')

let PRIVATE_KEY = process.env.PRIVATE_KEY || ''
if (PRIVATE_KEY && !PRIVATE_KEY.startsWith('0x')) {
  PRIVATE_KEY = '0x' + PRIVATE_KEY
}

/** @type {import('hardhat/config').HardhatUserConfig} */
module.exports = {
  solidity: '0.8.20',
  networks: {
    baseSepolia: {
      url: 'https://sepolia.base.org',
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
}
