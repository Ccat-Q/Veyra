# Veyra 测试说明

## 本地回归

在仓库根目录执行，失败时先排查该层，不要通过向真实供应商发请求代替单元测试。

```sh
node --test *-test.cjs
python3 -I -B ops-test.py
python3 -B data-test.py
python3 -B usage_health_test.py
```

桥测试使用本机临时端口和模拟上游；运维测试使用临时配置与模拟服务；数据测试构造合成归档，检查脱敏、关联与权限。可在命令前设置 `VEYRA_PROVIDER=sample` 检查非默认供应商 ID。

## 浏览器回归

`qa91/run.sh` 使用 systemd 临时单元、独立网络命名空间和临时目录。需要运行 `systemd-run` 的权限，并在 `qa91/runner.cjs` 指定位置提供 Chrome（默认 `/opt/magpie-browser-chrome/chrome`）。此环境仅用于可信本地页面与模拟数据，不能用于浏览外部网页。

```sh
./qa91/run.sh --no-shots
./qa91/run.sh
```

首条跳过截图，第二条同时生成截图。结果在 `qa91/results/`。覆盖中英文、桌面与手机、深浅色、语言覆盖与恢复、导航、详情、安装清单和操作确认。浏览器安装识别不等于已在实体手机完成安装。

## 已部署环境

先按[运维手册](operations.md)只读检查。`smoke.cjs` 仅用于受信任的目标主机，需要通过本机安全环境传入 `MAGPIE_WEB_KEY` 和 `VEYRA_ORIGIN`。不要把管理凭据写进命令历史、仓库或输出日志。默认检查环回面板，可传入与设置的 HTTPS 源完全一致的 `/veyra/` 地址。该脚本会建立管理会话并请求报价，可能产生审计记录，但不会执行付费推理或修改路由。

`check-marker.py` 是独立的 Magpie 集成实验，需要仅有回环设备的隔离网络与对应的本机 Magpie 二进制。不要在生产网络启动额外网关。控制台中确认运行性能测试则会发送计费请求，需另行授权。

## Native 与离线入口

```sh
systemd-run --quiet --wait --pipe -p PrivateNetwork=yes -p PrivateTmp=yes \
  -p ProtectSystem=strict /usr/bin/node "$PWD/qa91/viewer.cjs"
```

同一 Chrome 环境检查 `file://` 和 Native，包括语言、主题、移动抽屉、分支导航、差异类型、分页、SSE 切换和交接文件下载回读。要重建 README 截图，在 `/usr/bin/node` 前加 `-p ReadWritePaths="$PWD/docs/images" --setenv=VEYRA_SHOT="$PWD/docs/images/transport.png"`。只使用合成数据。`native-test.cjs` 另检查两端共享资源、未授权请求、CSP 和清单作用域。

独立 Codex CLI 的三种隔离验证见[接入验收](acceptance.md#c-真实-codex-客户端与模拟上游)。
