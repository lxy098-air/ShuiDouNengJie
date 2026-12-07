# MemoryChain Server（黑客松项目后端）

黑客松项目「这也能接」的独立后端仓库：Node.js (Express + Socket.IO) 游戏服务器 + Python 视觉服务。

## 结构

- `server/index.js` — HTTP / WebSocket 入口（Express + Socket.IO，静态托管构建产物）
- `server/game.js` — 核心玩法逻辑（接龙、红包回合、机器人出牌等）
- `server/album.js` — 相册 / 牌组 / 标签处理
- `server/vision.py` + `server/vision_labels.py` — Python 视觉识别服务（照片打标签）
- `test/` — node:test 单元与在线集成测试
- `requirements-vision.txt` — Python 视觉服务依赖

## 运行

```bash
npm install
npm start          # node server/index.js
npm run dev        # watch 模式
```

需要 Node.js >= 24（使用内置 `node:sqlite`）。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP / WebSocket 监听端口 |
| `MEMORY_DATA_DIR` | `./data` | 房间数据库、照片与日志的存放目录 |
| `MEMORY_PYTHON` | 自动探测 | 视觉识别用的 Python 解释器路径 |
| `MEMORY_SIGLIP_MODEL` | `google/siglip2-base-patch16-224` | 语义模型（本地目录或 HF 模型名） |
| `MEMORY_DINO_MODEL` | `facebook/dinov2-small` | 视觉特征模型（本地目录或 HF 模型名） |

## 测试

```bash
npm test
```

## 视觉服务

```bash
pip install -r requirements-vision.txt
```
