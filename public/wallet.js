import {hexlify, toUtf8Bytes, verifyMessage} from './ethers.js'

const $ = id => document.getElementById(id)
const wallets = new Map()
let session

function query(user) {
  $('address').value = user
  $('address').dispatchEvent(new Event('input'))
  if (user) $('lookup').requestSubmit()
}

function disconnect(reason) {
  const previous = session
  session = null
  if (previous) {
    previous.provider.removeListener('accountsChanged', previous.changed)
    previous.provider.removeListener('disconnect', previous.lost)
    if (previous.user && $('address').value.trim().toLowerCase() === previous.user.toLowerCase()) query('')
  }
  $('proof').hidden = $('disconnect').hidden = true
  $('verification').textContent = $('message').textContent = ''
  $('connection').textContent = reason
  for (const button of wallets.values()) button.disabled = false
}

function preview(user) {
  return ['Hyperliquid Demo · 本地签名练习', '来源 ' + location.origin,
    '地址 ' + user, '随机编号 ' + crypto.randomUUID(),
    '仅验证地址，不登录、不交易、不授权。'].join('\n')
}

function setAccount(current, accounts) {
  if (session !== current) return
  const user = Array.isArray(accounts) && accounts[0]
  if (typeof user !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(user)) {
    disconnect('钱包未提供可用的 EVM 地址，已断开本页连接。')
    return
  }
  if (current.user?.toLowerCase() === user.toLowerCase()) return
  current.user = user
  current.message = preview(user)
  $('connection').textContent = current.name + ' · ' + user
  $('proof').hidden = false
  $('message').textContent = current.message
  $('verification').textContent = ''
  $('sign').disabled = false
  query(user)
}

async function connect(provider, name) {
  if (session) return
  const current = session = {provider, name}
  current.changed = accounts => {
    if (!current.approved) current.pending = accounts
    else setAccount(current,accounts)
  }
  current.lost = () => {
    if (session === current) disconnect('钱包连接中断，请重新连接。')
  }
  for (const button of wallets.values()) button.disabled = true
  $('disconnect').hidden = false
  $('connection').textContent = '请在 ' + name + ' 中确认连接…'
  try {
    provider.on('accountsChanged',current.changed)
    provider.on('disconnect',current.lost)
    const accounts = await provider.request({method:'eth_requestAccounts'})
    current.approved = true
    setAccount(current,current.pending ?? accounts)
  } catch (error) {
    if (session === current) disconnect(error.code === 4001 ? '已取消连接。' : '连接失败，请检查扩展后重试。')
  }
}

function register(provider, name) {
  if (!provider || wallets.has(provider) || !['request','on','removeListener'].every(k => typeof provider[k] === 'function')) return
  const button = document.createElement('button')
  button.textContent = '连接 ' + name
  button.disabled = !!session
  button.onclick = () => connect(provider,name)
  $('providers').append(button)
  if (!wallets.size) $('connection').textContent = '连接后将自动向 Hyperliquid 查询该地址。请确认使用可信的钱包扩展。'
  wallets.set(provider,button)
}

$('disconnect').onclick = () => disconnect('已断开本页连接。要撤销站点权限，请在钱包扩展中操作。')
$('mine').onclick = () => query(session.user)
$('sign').onclick = async () => {
  const current = session
  const {user,message,provider} = current
  const valid = () => session === current && current.message === message
  $('sign').disabled = true
  $('verification').textContent = '等待钱包确认…'
  try {
    const signature = await provider.request({
      method:'personal_sign', params:[hexlify(toUtf8Bytes(message)),user.toLowerCase()]
    })
    if (!valid()) return
    const recovered = verifyMessage(message,signature)
    $('verification').textContent = recovered.toLowerCase() === user.toLowerCase()
      ? '验签通过 · 恢复出的地址 ' + recovered
      : '验签失败，签名地址与当前账户不一致。'
  } catch (error) {
    if (valid()) $('verification').textContent = error.code === 4001 ? '已取消签名。' : '签名或验签失败，请检查钱包支持情况。'
  } finally {
    if (valid()) $('sign').disabled = false
  }
}

// 优先使用 EIP-6963，让多个扩展分别提供自己的连接入口。
window.addEventListener('eip6963:announceProvider', ({detail}) => {
  if (typeof detail?.info?.name === 'string') register(detail.provider,detail.info.name)
})
window.dispatchEvent(new Event('eip6963:requestProvider'))
function legacy() {
  register(window.okxwallet,'OKX Wallet')
  if (window.ethereum?.isMetaMask && !wallets.has(window.ethereum)) register(window.ethereum,'MetaMask（兼容接口）')
}
legacy()
window.addEventListener('ethereum#initialized',legacy)
