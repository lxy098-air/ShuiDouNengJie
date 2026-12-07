# T133 照片接龙 · 前端

从牌桌原型原样拆出来的前端代码，游戏逻辑、样式、动效都没动，只把单文件拆成了多文件，方便放进后端项目里。

## 目录

```
t133-frontend/
├── index.html          # 页面结构
├── css/style.css       # 全部样式
├── js/app.js           # 游戏逻辑（本地演示版）
├── assets/cards/       # 15 张牌面照片（beach / hilltop / field … 按牌名命名）
├── assets/avatars/     # 6 张头像（avatar-1 ~ avatar-6）
└── README.md
```

## 本地跑起来

```bash
cd t133-frontend
python3 -m http.server 8000
```

浏览器打开 http://localhost:8000 就能玩。不建议直接双击 index.html（file:// 下个别动效可能受限）。

字体走了 Google Fonts（马善政、Noto Serif SC），没网时会回落到系统字体，不影响玩。

## 放进后端项目

把整个 `t133-frontend/` 拷到后端项目的静态目录里（比如 `static/` 或 `public/`），让后端把 `index.html` 当静态页 serve 出来就行。照片都在 `assets/` 里，路径全是相对引用，不用改。

## 接后端时要改的地方（都在 js/app.js）

现在是本地演示版：你是真人，另外两个是电脑自动出牌。接真后端时改这几处，其他不用动：

- `CARDS`（第 3 行）：牌的数据，`img / title / people / place / event`。后端下发牌组后，用后端给的牌替换掉这个对象，图片地址也按后端给的填。
- `onPlay(id, el)`（约 549 行）：你出牌的入口。现在是本地直接算，改成先发给后端、等后端回“合法”再落牌。
- `opponentTurn(idx)`（约 617 行）：两个电脑对手的回合。真联机时删掉这套模拟，改成收后端的广播：轮到谁、出了哪张、摸了几张。
- `doDraw()`：摸牌，改成向后端要牌。
- `finish()` / `win()`：结算，结算数据以后端为准。

也就是说：渲染、动画、特效全在前端不动；出牌合法性、轮次、发牌、胜负这些判定交给后端，前端只负责发动作、收状态、画出来。

## 已知未修项（路演前你定）

- 懒加载的 5 张牌面图（hilltop / camera / park / balloons / newborn）首次加载失败时没有重试，断网情况下会出“?”。修的话在 `js/app.js` 里给图片加 onerror 重试或开局预加载。
- 竖屏 390px 下中央大牌会被挤窄，标签竖排。路演用手机演示的话要先修竖屏布局。
