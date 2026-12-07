# T133 前后端整合说明

这个仓库现在前后端放在一起：前端是最新演示版，后端是队友的 MemoryChain Server。

## 结构

- `dist/index.html` —— 当前最新演示版（在线演示页导出的单文件，含照片上传、多选、整个文件夹上传、3–5 人可选、骰子定先手、机器人慢速出牌）。后端启动后就从 `dist/` 提供这个页面。
- `server/` —— 后端（Node + Socket.IO + Python 视觉服务）：`index.js`（HTTP/WS 入口）、`game.js`（接龙规则）、`album.js`（组牌/标签）、`vision.py` + `vision_labels.py`（视觉打标签，SigLIP 2 + DINOv2，首次运行需从 Hugging Face 下载模型）、`README.md`（后端原说明）。
- `test/` —— 后端测试（`game.test.js`、`online.test.js`，共 17 个用例）。
- `package.json` / `package-lock.json` —— 后端依赖（express、multer、sharp、socket.io），Node ≥ 24。
- `requirements-vision.txt` —— 视觉服务 Python 依赖。
- `.gitignore` —— 后端原文件。

## 怎么跑

```bash
npm install
npm start
```

后端起来后打开 `http://localhost:3000`（端口以 `server/index.js` 为准），看到的就是 `dist/` 里的演示页。

## 两点实话

1. **演示页目前仍是单机跑后端 `game.js` 的规则，还没有真正调后端接口。** 联机房间、照片上传到服务器、视觉打标签都没接——页面里的上传、组牌、3–5 人、骰子都是浏览器本地跑的。真要连起来，需要前端加 Socket.IO 客户端、走 `POST /api/rooms` 等接口，那是下一步。
2. **仓库根目录原有的 `index.html`、`css/`、`js/`、`assets/` 是更早的脚本演示版，这次没删、也没动。** 当前演示版以 `dist/` 为准。
