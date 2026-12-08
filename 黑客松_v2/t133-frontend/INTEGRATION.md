# 前后端整合

前端通过 HTTP 创建和加入房间、管理相册并读取照片，通过 Socket.IO 发送准备和对局操作、接收房间快照。联机时，发牌、合法操作、倒计时、机器人和结算由后端管理。

## 运行两个进程

在项目目录安装依赖后，分别在两个终端执行：

```sh
npm start
```

```sh
npm run frontend
```

默认前端地址为 `http://localhost:8080`，后端端口为 `3000`。在同一局域网访问时，用前端机器的局域网 IP 加前端端口打开页面，默认配置会使用同一个主机名连接后端端口。

## 自定义部署

- 后端接受 `PORT`。前端静态服务接受 `FRONTEND_PORT` 和 `MEMORY_BACKEND_URL`。前端进程也读取 `PORT` 作为默认后端端口。
- 通过同一台电脑上的反向代理提供 HTTPS 时，可以将后端的 `MEMORY_HOST` 设置为 `127.0.0.1`，代理直接转发到这个本地地址。
- 配置非默认前端来源时，在后端进程中设置 `MEMORY_FRONTEND_ORIGINS`。值为逗号分隔的完整来源，含协议及非默认端口。
- 将 `web/` 发布到其他静态托管服务时，在部署副本的 `connection.json` 中设置 `backendUrl` 为后端源地址，如 `https://api.example.com`。同源部署可使用空配置 `{}`。
- 反向代理需要转发 `/api/`、`/socket.io/` 及其 WebSocket 升级请求。

后端的照片、房间数据库和识别缓存由 `MEMORY_DATA_DIR` 指定，默认写入 `data/`。
