# Hyperliquid 盘口实验室

使用 Node.js 24。首次在项目根目录运行 `npm ci`，再运行 `npm start`，打开 http://127.0.0.1:5173 。按 Ctrl+C 停止。修改代码后重启服务并刷新页面。主网只读。交易练习页仅向 Hyperliquid 测试网发送指令。

## 第六阶段 · 本地模拟跟单

打开 [模拟跟单](http://127.0.0.1:5173/copy)，点击「填入示例地址」再选择「回放最近成交」。尝试把每币上限从 500 改成 10 USD，比较相同成交下的模拟数量、缩量和跳过记录。两次取到的主网数据可能有变化。

- **数据范围**　copy-feed.js 请求主网 [userFills 与 allMids](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)，从最近最多 2,000 笔成交中筛选 BTC、ETH、SOL。每次启动从空仓开始，不导入已有仓位。只读，无需钱包授权。
- **监听**　首次读取只建立进度，之后每次请求完成约 10 秒后再查。按时间、币种和 tid 去重。若找不到上次进度或读取失败就停止，保留上一次快照。适合本地学习，后台标签页可能延迟轮询。
- **策略**　public/simulator.js 以来源成交价模拟。开仓量等于新增数量乘以开仓比例，超出每币名义上限时缩量或跳过。减仓按来源仓位减少的比例操作。例如来源从 10 减到 6，模拟仓从 1 减到 0.6。没有对应仓位就跳过减仓。反手先平旧仓，再按超出原仓的部分开新仓。
- **盈亏**　持仓均价按数量加权，已实现盈亏按模拟平仓价计算，浮动盈亏按本次读取的中间价估算。没有计入资金费率、手续费、滑点、杠杆保证金、强平及交易精度。名义上限只约束开仓，不限制后续价格变化或亏损。
- **保存**　sessionStorage 仅保留当前标签页最近一次模拟的配置、进度、仓位和最近 100 条记录，刷新后只查看，不自动恢复监听。开始新的回放或监听会替换旧记录。可手动清除。

运行 `npm test` 检查模拟计算。安装 Playwright 浏览器后，运行 `npm run test:copy` 以真实主网数据回放，并用受控成交序列验证模拟监听。

## 第五阶段 · 测试网交易

打开 [测试网交易](http://127.0.0.1:5173/trade)。页面仅访问 api.hyperliquid-testnet.xyz，主网持仓查询仍在 /account。练习需使用普通 EVM 钱包账户。交易需要测试网保证金，[官方水龙头及资格说明](https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/testnet-faucet)。无资金也能查看行情和订单预览，或运行下面的拦截测试。

1. 选择 BTC、ETH 或 SOL。public/trade.js 读取 meta、l2Book，连接钱包后还会查询 clearinghouseState、openOrders 和 activeAssetData。资产编号取自当前测试网 universe 的下标。数据为快照，操作前请刷新。
2. 设置保证金模式与杠杆需单独确认。普通限价单采用 GTC，买入或卖出可能先抵消已有反向仓位。开仓名义价值至少 10 USD，精度参考[官方规则](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size)。当前合约的挂单可按订单编号撤销。
3. 平仓时自行填写可接受的价格边界。页面按快照数量发出反向 reduce-only IOC 限价单，可能只成交部分或完全不成交，未成交部分会取消。查看回执和刷新后的剩余仓位。
4. 确认框展示实际 action、nonce、两分钟提交有效期和 connectionId。有效期只限制签名指令的提交时间，已挂出的 GTC 不会自动过期。浏览器用 @nktkas/hyperliquid 生成 L1 签名请求，使用 ethers 本地验签，再向测试网 [exchange](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint) 提交。钱包可能只显示 Exchange / Agent、source b 与哈希，核对一致再确认。签名域 chainId 1337 固定，某些钱包可能拒签，页面不会自动切换网络。
5. 切换账户或断开会放弃尚未提交的指令。已发出的指令无法通过断开撤回。若结果未知，先核查挂单、成交历史和仓位，避免重复下单。

执行 `npx playwright install chromium --only-shell` 后运行 `npm run test:trade`。浏览器测试使用临时签名钱包，查询真实测试网数据，模拟已有仓位及挂单，拦截所有交易写入并模拟回执。该测试不证明真实扩展可签名或测试网已接受交易。`npm test` 另含[官方 Python SDK 测试向量](https://github.com/hyperliquid-dex/hyperliquid-python-sdk/blob/master/tests/signing_test.py)与订单参数校验。

## 第四阶段 · 连接扩展钱包，练习消息签名

1. 在已启用 OKX Wallet 或 MetaMask 扩展的浏览器打开 [钱包持仓](http://127.0.0.1:5173/account)。OKX 交易所的网页登录状态无法代替扩展。没有扩展时仍可手动查询。
2. public/wallet.js 通过 [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) 接收扩展声明，并兼容 window.okxwallet 和 window.ethereum。钱包名称由扩展提供，请自行核对扩展来源。点击连接才会请求 eth_requestAccounts。连接和切换账户后，页面自动用该公开地址查询 Hyperliquid 主网。
3. 签名可选。确认页面上的来源、地址、随机编号和练习文本与钱包提示一致，再确认 personal_sign。浏览器通过本地 ethers.verifyMessage 恢复签名地址并与已连接地址比较。签名不会提交给后端。练习仅适用于普通 EVM 外部账户，不实现智能合约钱包验签、身份登录、交易或资金授权。
4. 手动查询其他地址不会改变签名账户。「查询已连接地址」回到钱包持仓。「断开本页连接」移除监听并清空当前连接，不撤销扩展中的站点权限。要撤销权限，请到钱包设置中操作。

浏览器测试需先运行 `npx playwright install chromium --only-shell`，再运行 `npm run test:wallet`。该测试在独立浏览器里模拟扩展，使用临时钱包签名和真实主网地址查询，不会访问个人浏览器配置。实际扩展弹窗需在安装对应钱包的环境中验证。

## 第三阶段 · 查询钱包持仓和未实现盈亏

打开 [钱包持仓](http://127.0.0.1:5173/account)，点击「试用示例地址」或输入自己的 EVM 公开地址。示例数据来自主网，持仓会变化。查询只需公开地址，不要输入私钥、助记词或交易所登录信息。

1. public/account.js 请求本地 GET /api/account?user=0x… 。server.js 校验地址后，由 account.js 向 [Hyperliquid 永续账户接口](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals) 发送 clearinghouseState。地址会发给 Hyperliquid，账户数据不写入 SQLite。
2. 展开原始响应，比较 assetPositions 中每个 position 的 szi（正多负空）、entryPx、leverage、unrealizedPnl 和 liquidationPx。接口返回 null 的强平价显示为 —。页面将非零持仓的未实现盈亏相加，不包含已实现盈亏。
3. 查询仅覆盖该地址的默认永续市场，不聚合子账户、其他市场或现货。合约账户价值取自 marginSummary.accountValue，不能当作统一账户总资产。手动查询刷新，空仓不表示地址无资产。

## 第二阶段 · 观察实时推送

1. 选择 BTC、ETH 或 SOL，在浏览器开发者工具 Network 中打开 `/api/stream?coin=BTC&interval=1m`，查看 EventStream。浏览器通过 SSE 接收本地 Node.js 服务的单向推送，WebSocket 连接由后端建立。
2. 在 stream.js 中找到 [WebSocket 订阅](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions)。每个页面连接订阅 l2Book 和 candle，同时通过 HTTP candleSnapshot 加载历史。服务按[心跳协议](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/timeouts-and-heartbeats)定期发送 ping。连续 35 秒未收到任何消息时关闭流，浏览器会尝试重连。盘口更新没有固定频率，请留意快照时间。
3. 在 public/app.js 中查看 book、snapshot、candle 事件。public/chart.js 按开盘时间合并同一根 K 线，避免较早的历史响应覆盖成交笔数更多的实时数据。保留最近 80 根，窄屏展示其中一部分。
4. 在 1 分钟、5 分钟、1 小时之间切换，移动指针查看开高低收。最新一根尚可能变化。成交价取自实际成交，盘口中间价是买一和卖一的均值，两者可能不同。
5. 取消实时行情会冻结页面并关闭订阅。点击「暂停并获取快照」可单独查询一次盘口。重新勾选后恢复订阅。每个标签页会独立占用连接，注意[官方限流](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits)。

## 第一阶段 · 跟踪一次快照请求

- public/app.js 的 load() 请求 `GET /api/book?coin=BTC`。server.js 将 `{"type":"l2Book","coin":"BTC"}` 提交到 [info 接口](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)。上游超时返回 504，其他上游失败返回 502。
- 展开 JSON，对照 levels[0][0].px 和 levels[1][0].px 手算中间价。后端使用 JavaScript Number，只适合行情演示。
- 手动获取成功后写入 lab.sqlite 的 snapshots 表。实时模式每条连接按盘口时间间隔至少 3 秒采样一次。按币种和时间去重，每币种最多保留 1000 条。浏览器通过 `GET /api/history?coin=BTC` 查询最近 10 条，关闭页面后停止采集。

运行 `npm test` 测试 K 线合并和本地接口。集成测试使用内存数据库，需联网查询真实账户、BTC 盘口及 ETH 推送，行情静默或网络受限时可能超时。
