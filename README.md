# GiveGasless

Gasless donation platform on Base Sepolia. Donors contribute to causes with TYI_MOCK_USD — the [Universal Gas Framework](https://universalgasframework.com) handles gas sponsorship so donors never need ETH.

Built for the UGF Hackathon using [`@tychilabs/react-ugf`](https://www.npmjs.com/package/@tychilabs/react-ugf).

## Stack

**Frontend:** Vite + React 18 + TypeScript · Tailwind CSS v4 · ethers.js v6  
**Contract:** Solidity ^0.8.20 (Hardhat)  
**Network:** Base Sepolia (chain ID `84532`)  
**Gas sponsorship:** UGF testnet (x402 with TYI_MOCK_USD)

## Quick start

```sh
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Demo mode

No wallet, no tokens, no setup. Click **"Try Demo — No Wallet Needed"** on the landing page — it simulates a full donation flow with a random address.

## How donations work

1. User picks a cause and enters an amount.
2. A "Pay Gas" modal opens — UGF estimates the gas cost in TYI_MOCK_USD.
3. User confirms → signs an ERC-3009 permit (TYI_MOCK_USD transfer) in their wallet.
4. UGF relayers cover the Base Sepolia gas and forward the encoded `donate()` call to the contract.
5. The donation is recorded on-chain. No ETH leaves the donor's wallet.

## Contract

Deployed at [`0x7d0a54Cf854A3e9F2EE8F6d9ce25d8eB2945c7C0`](https://sepolia.basescan.org/address/0x7d0a54Cf854A3e9F2EE8F6d9ce25d8eB2945c7C0) on Base Sepolia.

| Function | Description |
|---|---|
| `donate(string cause, uint256 amount)` | Records donation, emits `DonationReceived`. First donation per cause per address also emits `BadgeMinted`. |
| `withdraw()` | Owner-only. Sends contract ETH balance to owner. |
| `donationCount()` | Total donations (used by frontend polling). |
| `totalPerCause(string)` | Aggregated amount per cause. |
| `hasBadge(address, bytes32)` | Per-cause badge tracker. |

Solidity source: `contracts/Donation.sol`

## Commands

| Command | Description |
|---|---|
| `npm run dev` | Start Vite dev server |
| `npm run build` | Typecheck + production build |
| `npm run preview` | Serve production build locally |
| `npm run compile` | Compile Solidity contracts |
| `npm run deploy` | Deploy contract to Base Sepolia |
| `npm run test` | Run Hardhat contract tests (8 tests) |
| `npx hardhat node` | Local Hardhat node (deploy with `--network localhost`) |

## Frontend deployment

The app is a static Vite site. Build and host `dist/` anywhere:

```sh
npm run build
# then deploy dist/ to Vercel, Netlify, GitHub Pages, etc.
```

No server or environment variables needed — `CONTRACT_ADDRESS`, `RPC_URL`, and `CHAIN_ID` are hardcoded in `src/config/index.ts`.

## Contract deployment

```sh
cp .env.example .env
# Edit .env: PRIVATE_KEY=your_key_without_0x_prefix
npm run compile && npm run deploy
```

The deployer wallet needs Base Sepolia ETH for gas.

### Hardhat CJS note

`hardhat.config.cjs`, `scripts/deploy.cjs`, and `test/Donation.test.cjs` use `.cjs` because `package.json` sets `"type": "module"`. Do not rename them to `.ts`.

## Known issue — SDK patch (re-apply after `npm install`)

`@tychilabs/react-ugf@1.0.8` sends the tx inside its `buildTx` callback and returns `{ hash, wait }`, but the testnet SDK expects a raw `TransactionRequest`. Edit both `dist/index.mjs` and `dist/index.js` in `node_modules/@tychilabs/react-ugf`:

Replace the `buildTx` callback body (inside `client.chains.evm.sponsorAndExecute`) with:

```js
return tx;
```

## Links

- [UGF Docs](https://universalgasframework.com/docs)
- [UGF Faucet](https://universalgasframework.com/faucets) — claim TYI_MOCK_USD for testing
- [Contract on BaseScan](https://sepolia.basescan.org/address/0x7d0a54Cf854A3e9F2EE8F6d9ce25d8eB2945c7C0)
