# Hanako API 稳定性增强插件

> HanaAgent 社区插件：当模型中转 API 因临时服务故障中断当前对话时，自动等待并续接。
>
> HanaAgent community plugin that automatically continues an interrupted conversation after transient model-provider failures.
>
> モデル中継 API の一時的な障害で中断した会話を、自動的に待機して継続する HanaAgent プラグインです。

- Hana 插件 ID / Plugin ID / プラグイン ID: `provider-recovery`
- 当前版本 / Current version / 現在のバージョン: `0.1.1`

## Features / 功能 / 機能

- 全局监听 HanaAgent session 事件，兼容已经打开的旧聊天。
- 通过 `session:send` 自动发送“继续”完成续接。
- 有限模式：最多重试 3 次，等待 2 秒、4 秒、8 秒。
- 无限模式：每次失败等待 2 秒后持续重试。
- 工具已经执行后停止自动重放，避免重复创建任务、写文件或发送通知。
- 不修改 Hana Core 或已安装的 bundle。

## Retry policy / 重试规则 / 再試行ルール

| Error / 错误 / エラー | Action / 处理 / 処理 |
| --- | --- |
| 402、502、503、504、529 | Retry / 重试 / 再試行 |
| 网络断开、超时、空响应 | Retry / 重试 / 再試行 |
| 422 且正文明确表示过载、容量不足、暂时不可用或建议重试 | Retry / 重试 / 再試行 |
| 400、401、403 | Do not retry / 不重试 / 再試行しない |
| 普通 422、参数错误、模型不存在、上下文溢出 | Do not retry / 不重试 / 再試行しない |
| 本轮已执行工具 | Do not replay / 不自动重放 / 自動再実行しない |

模型不存在、参数错误等确定性错误不会被无限重试。无限模式只针对临时性服务故障生效。

## Install / 安装 / インストール

### From ZIP / 使用 ZIP / ZIP から

1. 下载 Releases 中的 `provider-recovery-0.1.1.zip`。
2. 打开 HanaAgent → 设置 → 插件。
3. 将 ZIP 拖入安装区，或使用文件选择器选择 ZIP。
4. 打开“允许全权插件”。
5. 在插件配置中打开总开关，并选择有限或无限模式。
6. 在插件诊断中确认显示名称为 `Hanako API 稳定性增强插件`，版本为 `0.1.1`，状态为 `loaded` / `activated`。

### From source / 使用源码 / ソースから

将仓库中的插件目录安装到 HanaAgent 插件安装区。插件根目录必须直接包含 `manifest.json` 和 `index.js`。

## Configuration / 配置 / 設定

插件只有两个设置：

- `启用自动重试 / Enable automatic retry / 自動再試行を有効にする`
- `重试模式 / Retry mode / 再試行モード`
  - `有限重试 / Limited retries / 有限回再試行`
  - `无限重试 / Infinite retries / 無限再試行`

配置由 HanaAgent 自动保存。插件数据目录为 `${HANA_HOME}/plugin-data/provider-recovery/`。

## Compatibility / 兼容性 / 互換性

当前最低版本：HanaAgent `0.447.0`。

恢复逻辑通过 Hana 插件生命周期提供的全局 EventBus 和公开的 `session:send` 能力实现。`extensions/provider-recovery.js` 仅作为旧版本兼容占位，不承担核心恢复逻辑。

如果未来 HanaAgent 的事件字段或 `session:send` 协议发生变化，插件会保留错误日志并停止自动动作，不会修改或破坏 Hana Core。

## Development / 开发 / 開発

```powershell
node --check .\index.js
node --check .\extensions\provider-recovery.js
```

## Release integrity / 发布完整性 / リリース完全性

- Version / 版本 / バージョン: `0.1.1`
- ZIP: `provider-recovery-0.1.1.zip`
- SHA-256: `158030C8D164E64CD5623BB07726DB922E03D62EB39B8D55EA640234B01A9EAA`

## License / 许可证 / ライセンス

MIT，详见 [LICENSE](LICENSE)。
