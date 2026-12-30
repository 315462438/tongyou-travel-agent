# AI 对话页分层 验收用例

| # | 用例 | 自动化 |
| --- | --- | --- |
| 1 | 桌面/手机 × 白天/深色/雪景：标题栏、标签栏、输入框、用户气泡、「接下来」与同高度的正文底色对比在 1.04–1.8 之间 | `ai-surface-browser.mjs` |
| 2 | 输入框占位文字、提示文字、气泡文字对比度 ≥ 4.5 | 同上 |
| 3 | 输入框里的按钮和文字四边至少留 3px | 同上 |
| 4 | 手机输入框贴底（距底 < 24px）；雪景下留 88px 以上，不被圣诞树盖住 | 同上 |
| 5 | 雪花按钮不压住输入框 | 同上 |
| 6 | 初步判断排在完整攻略前面，徽章写「完整分析见下方」 | 同上 + `interaction-utils.test.mjs` |
| 7 | 返回顺序只在本轮内调整，不跨轮，`running` 不受影响 | `tests/test_wait_experience.py` |
| 8 | `.composer` 必须有底色、边框、内边距 | `interaction-utils.test.mjs` |
| 9 | 地点卡、追问、候选城市、预算、确认、登录等所有圆角框，底色或边框至少一样和背景分得开（≥ 1.05） | `ai-surface-browser.mjs` |
| 10 | 桌面输入框与正文左边对齐；「导航」按钮文字对比度 ≥ 4.5 | 同上 |

运行：

```bash
cd frontend && npm test
npx vite --port 4185 --strictPort          # 另开终端
AI_QA_URL=http://localhost:4185/travel/ npm run test:ai-surface   # 需 Playwright 和 Chrome
cd backend && .venv/bin/python -m pytest tests/test_wait_experience.py -q
```
