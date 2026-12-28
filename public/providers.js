export function discover(register) {
  // 优先使用 EIP-6963，让多个扩展分别提供自己的连接入口。
  window.addEventListener('eip6963:announceProvider', ({detail}) => {
    if (typeof detail?.info?.name === 'string') register(detail.provider,detail.info.name)
  })
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  function legacy() {
    register(window.okxwallet,'OKX Wallet')
    if (window.ethereum?.isMetaMask) register(window.ethereum,'MetaMask（兼容接口）')
  }
  legacy()
  window.addEventListener('ethereum#initialized',legacy)
}
