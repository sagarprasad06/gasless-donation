const { expect } = require('chai')
const { ethers } = require('hardhat')

describe('Donation', function () {
  let donation, owner, donor, other

  beforeEach(async function () {
    ;[owner, donor, other] = await ethers.getSigners()
    const Donation = await ethers.getContractFactory('Donation')
    donation = await Donation.deploy()
    await donation.waitForDeployment()
  })

  it('should deploy and set owner', async function () {
    expect(await donation.owner()).to.equal(owner.address)
  })

  it('should accept a donation and mint badge', async function () {
    const causeHash = ethers.keccak256(ethers.toUtf8Bytes('education'))
    const tx = await donation.connect(donor).donate('education', ethers.parseEther('50'))
    await expect(tx)
      .to.emit(donation, 'DonationReceived')
      .withArgs(0, donor.address, 'education', ethers.parseEther('50'), await time())
      .and.to.emit(donation, 'BadgeMinted')
      .withArgs(donor.address, 'education')

    expect(await donation.hasBadge(donor.address, causeHash)).to.be.true
    expect(await donation.donationCount()).to.equal(1n)
    expect(await donation.totalPerCause('education')).to.equal(ethers.parseEther('50'))
  })

  it('should mint badge only on first donation per cause', async function () {
    const causeHash = ethers.keccak256(ethers.toUtf8Bytes('education'))
    await donation.connect(donor).donate('education', ethers.parseEther('10'))
    expect(await donation.hasBadge(donor.address, causeHash)).to.be.true

    const tx = await donation.connect(donor).donate('education', ethers.parseEther('20'))
    await expect(tx).to.not.emit(donation, 'BadgeMinted')
  })

  it('should mint badges per cause independently', async function () {
    const eduHash = ethers.keccak256(ethers.toUtf8Bytes('education'))
    const healthHash = ethers.keccak256(ethers.toUtf8Bytes('health'))

    await donation.connect(donor).donate('education', ethers.parseEther('10'))
    expect(await donation.hasBadge(donor.address, eduHash)).to.be.true
    expect(await donation.hasBadge(donor.address, healthHash)).to.be.false

    await donation.connect(donor).donate('health', ethers.parseEther('20'))
    expect(await donation.hasBadge(donor.address, healthHash)).to.be.true
  })

  it('should mint badges per donor independently', async function () {
    const causeHash = ethers.keccak256(ethers.toUtf8Bytes('education'))

    await donation.connect(donor).donate('education', ethers.parseEther('10'))
    expect(await donation.hasBadge(donor.address, causeHash)).to.be.true
    expect(await donation.hasBadge(other.address, causeHash)).to.be.false

    await donation.connect(other).donate('education', ethers.parseEther('20'))
    expect(await donation.hasBadge(other.address, causeHash)).to.be.true
  })

  it('should aggregate multiple donations per cause', async function () {
    await donation.connect(donor).donate('education', ethers.parseEther('10'))
    await donation.connect(donor).donate('education', ethers.parseEther('20'))
    expect(await donation.totalPerCause('education')).to.equal(ethers.parseEther('30'))
  })

  it('should track different causes independently', async function () {
    await donation.connect(donor).donate('education', ethers.parseEther('10'))
    await donation.connect(donor).donate('health', ethers.parseEther('20'))
    expect(await donation.totalPerCause('education')).to.equal(ethers.parseEther('10'))
    expect(await donation.totalPerCause('health')).to.equal(ethers.parseEther('20'))
  })

  it('should reject zero-amount donation', async function () {
    await expect(
      donation.connect(donor).donate('education', 0)
    ).to.be.revertedWith('Amount must be > 0')
  })

  it('should reject empty cause', async function () {
    await expect(
      donation.connect(donor).donate('', ethers.parseEther('1'))
    ).to.be.revertedWith('Cause cannot be empty')
  })

  it('should allow owner to withdraw', async function () {
    const addr = await donation.getAddress()
    await ethers.provider.send('hardhat_setBalance', [
      addr,
      '0x' + ethers.parseEther('1').toString(16),
    ])
    expect(await ethers.provider.getBalance(addr)).to.equal(ethers.parseEther('1'))

    const balanceBefore = await ethers.provider.getBalance(owner.address)
    const tx = await donation.connect(owner).withdraw()
    const receipt = await tx.wait()
    const gas = receipt.gasUsed * receipt.gasPrice
    const balanceAfter = await ethers.provider.getBalance(owner.address)
    expect(balanceAfter - balanceBefore + gas).to.equal(ethers.parseEther('1'))
  })

  it('should reject withdraw from non-owner', async function () {
    await expect(
      donation.connect(donor).withdraw()
    ).to.be.revertedWith('Only owner')
  })
})

async function time() {
  const block = await ethers.provider.getBlock('latest')
  return block.timestamp
}
