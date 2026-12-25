# 05　实施成果说明

> ClassFlow v1.1 · 阶段五成果（D5）。本目录包含可运行源码、自动化测试、归档样例与现场演示页。

---

## 1. 目录结构

```
05-实施成果/
├── baseline-v1.0/                  # 教师发放的 v1.0 基线（classflow.js 原件；classflow-cloud.js 中 2 处凭据已脱敏为占位符）
│   ├── classflow.js                # v1.0 主文件（1143 行，名单/考勤/上传/弹幕/练习）
│   └── classflow-cloud.js          # v1.0 云端数据层（15 方法 + 2 秒轮询；凭据字面量已替换为占位符）
├── index.html                      # 现场演示页（双击即可在浏览器打开）
├── config.local.js.example         # 受控端本地配置模板（不含凭据；实际 config.local.js 被 .gitignore 排除）
├── classflow.js                    # 优化版 = v1.0 全文（2 处 Node 兼容守卫 + 头注释）+ 增量层（ClassFlowQA，1603 行）
├── classflow-cloud.js              # 优化版 = v1.0 全文（头注释 + 凭据运行时注入）+ 增量层（ClassFlowCloudQA，426 行）
├── tests/
│   ├── run-tests.js                # 自动化测试（26 条：TC-01~20 + RG-01~06 v1.0 回归）
│   └── test-results.json           # 真实运行输出（26/26 通过）
└── classrooms/DEMO2026001/
    ├── roster.json                 # 名单（假名化，无明文）
    ├── attendance.json             # 考勤
    ├── danmaku.json                # 弹幕
    ├── questions.json              # 题目
    ├── answers.json                # 答卷
    ├── stats.json                  # 统计
    ├── audit.json                  # 审计
    └── manifest.json               # 文件清单 + SHA-256 校验和 + 隐私声明
```

---

## 2. 运行方式（判卷人复核步骤）

**环境**：Node.js ≥ 14（仅测试脚本需要）；浏览器（演示页，任何现代浏览器）。无需安装第三方依赖，无需联网。

### 2.1 语法检查

```bash
cd 05-实施成果
node --check classflow.js
node --check classflow-cloud.js
```

### 2.2 自动化测试

```bash
node tests/run-tests.js
```

预期输出：26 条用例全部 `[PASS]`（20 条功能用例 + 6 条 v1.0 基线回归），汇总"总数 26 | 通过 26 | 失败 0"，并刷新 `tests/test-results.json` 与归档样例文件。RG-01~06 在 vm 模拟浏览器环境加载优化版，真实调用 v1.0 原接口并触发 DOM 弹窗，验证名单解析、列映射、名单 JSON、云端 15 方法、五类 DOM 入口完整保留。

### 2.2.1 基线哈希核对（可选）

```bash
# ① 教师原件（初始导入提交 3dd6833 的 blob）
git show 3dd6833:05-实施成果/baseline-v1.0/classflow.js | md5sum
# 应为 adad0a033c750bed3681346de0302c65（sha256 4bcfb3c8…，1143 行，56424 字节）
git show 3dd6833:05-实施成果/baseline-v1.0/classflow-cloud.js | md5sum
# 应为 b4965292293541ad6d5a9aab125405dd（sha256 68edbeef…，208 行）
# ② 当前提交里的两个基线文件（classflow-cloud.js 已脱敏）
git show HEAD:05-实施成果/baseline-v1.0/classflow.js | md5sum
# 应为 adad0a033c750bed3681346de0302c65（未改动，与原件同一 blob）
git show HEAD:05-实施成果/baseline-v1.0/classflow-cloud.js | md5sum
# 应为 c8e0f5a1b178e21134f130639cd25784（脱敏副本，sha256 a51d5526…，211 行，8497 字节）
# ③ 交付版优化文件行数
wc -l 05-实施成果/classflow.js 05-实施成果/classflow-cloud.js
# 应为 1603 / 426
```

> **口径提示**：`.gitattributes` 统一 `eol=lf`，**仓库里（blob）**的文件是 LF 行尾，上面的哈希都按这个口径算。若在 Windows 上直接对**工作区文件**执行 `md5sum`，可能得到另一组值（如 `b08b7436…`）——那是编辑器把文件另存成了 CRLF 所致，内容逐行相同、提交时会被 Git 归一为 LF。**核对请用 `git show <提交>:<路径> | md5sum`**，不受本机行尾影响。

**基线来源与脱敏说明**：

| 文件 | 教师原件（`3dd6833`） | 当前提交（HEAD） | 差异 |
| --- | --- | --- | --- |
| `baseline-v1.0/classflow.js` | md5 `adad0a03…` / sha256 `4bcfb3c8…` / 1143 行 | 同左（未改动） | 无，逐字节一致 |
| `baseline-v1.0/classflow-cloud.js` | md5 `b4965292…` / sha256 `68edbeef…` / 208 行 | md5 `c8e0f5a1…` / sha256 `a51d5526…` / 211 行 | 2 处凭据→占位符 + 各 2 行说明注释，其余逐行相同 |

脱敏原因：任务书一票否决第 3 条要求"提交物不得泄露 GitHub PAT、云端密钥等凭据（即使为测试用）"。原件中 `publishableKey`（课程云端 publishable key）与 `teacherCode`（v1.0 演示口令）属凭据类字面量，已在提交副本中替换为 `__REDACTED_V1_PUBLISHABLE_KEY__` / `__REDACTED_V1_TEACHER_CODE__` 占位符并各加两行注释；其余部分与原件逐行相同，仍可对照 v1.0 的 15 个方法签名。原件哈希保留在上表与 `06-测试报告.md`/`08-AI交互过程证明.md` 的核验记录中，可用 `git show 3dd6833:…` 或浏览初始导入提交复算比对。

### 2.2.2 归档校验和独立复核

```bash
cd 05-实施成果/classrooms/DEMO2026001
sha256sum roster.json attendance.json danmaku.json questions.json answers.json stats.json audit.json
# 7 条哈希与 manifest.json 逐条一致（manifest.checksumBasis = pretty-json-2-space-utf8）
```

### 2.2.3 与 v1.0 的衔接方式

优化版采用"**真实 v1.0 全文（仅 2 处 Node 兼容守卫 + 新增文件头注释；交付版云端凭据改为运行时注入）+ 文末增量层**"结构：v1.0 的全部函数与接口保留在文件上半部分（浏览器端 `window.ClassFlow` / `window.ClassFlowCloud`），Week15/16 的增量优化挂载在独立命名空间 `window.ClassFlowQA` / `window.ClassFlowCloudQA`，二者并存、互不覆盖。`node --check` 兼容守卫仅在 Node 测试环境生效，浏览器行为与 v1.0 一致；教师发放的基线保存在 `baseline-v1.0/` 供对照（其中 `classflow-cloud.js` 的 2 处凭据字面量已脱敏为占位符，原件哈希见 §2.2.1）。

### 2.3 现场演示

直接双击 `index.html`（或用浏览器打开）。页面顶部是「一键开课」，下面分 ①～⑤ 五个功能区和复核说明，按钮均调用真实模块函数：

0. **一键开课（整堂课串演）**：点「▶ 一键开课（演示）」→ 生成一次性课堂码并打开互动面板（默认教师身份）→ 教师发布题目 → 切到学生端发弹幕（同一学生重复相同内容会被拦截）、答题（不可重复作答）→ 切回教师端看统计、隐藏弹幕 → 点「下课并生成归档」回到 ② 区看 8 个归档文件；纯本地内存，不联网、不写云端。
1. **名单检查**：粘贴名单 →「检查名单并预览」→ 看重复/不合法/专业没填的标注与「成功几行 / 跳过几行」汇总；
2. **课后归档**：「生成归档文件（8 个）」→ 看 7 类过程数据 + manifest（共 8 文件）清单与脱敏名单（浏览器只生成内容并列清单，已落盘的同一批文件在 `classrooms/DEMO2026001/`）；
3. **教师身份**：「生成课堂码」→「校验这个码」/「故意输错试试」→ 看哈希域校验结果（课堂盐为本页随机生成的会话盐）；
4. **弹幕与答题**：「进入课堂互动（学生 / 教师）」→ 切换身份发弹幕、出题、答题、看统计；「去重演示」→ 看首次拉取 2 条、再次拉取 0 条（游标去重生效）；同一学生重复相同内容被内容去重拦截；
5. **统计与点名**：「统计答题结果」/「导出 CSV」/「抽取 3 人」→ 看占比、正确率与可复现序列；
6. **复核说明**：文件清单与复核命令。

---

## 3. 关键实现说明

| 改进 | 关键落点（函数） | 说明 |
| --- | --- | --- |
| M1 名单健壮性 | `parseRosterText` / `guessMapping` / `validateRoster` / `importSummaryText` | CSV/TSV/JSON 解析、列映射推断、重复/格式/缺省校验、行号与汇总 |
| M2 数据入仓 | `pseudonymize` / `buildManifest` / `archiveClassroom` | 单向假名化 + 落盘字节 SHA-256/字节数 + 七类过程数据一次归档（共 8 文件） |
| M3 身份可信 | `issueTeacherCode` / `checkTeacherCode` / `writeAudit` | 一次性码 + SHA-256 加盐哈希域比对 + 审计 |
| A4 统计增强 | `computeStats` / `statsToCsv` | 选项占比、正确率、空状态、带 BOM 的 CSV |
| 可靠同步 | `createSync`（`classflow-cloud.js`） | 游标去重、连续失败降级、可见补拉、单定时器守卫 |
| 公平点名 | `randomRollCall` / `mulberry32` | 带种子确定性 PRNG + Fisher-Yates，可复现 |

---

## 4. 数据边界与安全声明

- 所有演示与测试使用**测试课堂号 DEMO2026001** 与本地 mock transport，**未对线上云端生产数据执行任何写入/删除**（遵守任务书 1.2 第 3 条）。
- 交付代码（`classflow.js` / `classflow-cloud.js` / `index.html` / `tests/`）与文档正文**不含明文口令、密钥或 GitHub 令牌**；`CFG.teacherCode` 与 `CFG.publishableKey` 均为运行时注入（默认 `null`），受控端配置模板见 `config.local.js.example`，真实 `config.local.js` 已由 `.gitignore` 排除。全目录扫描时仅会命中：`classflow.js` 上传弹窗占位提示文案中的 `ghp_` 前缀、`tests/run-tests.js` 的分片检测词、以及文档中讨论脱敏时引用的占位符/检测模式，均非凭据值。
- 教师发放的 v1.0 基线保存在 `baseline-v1.0/` 作对照证据：`classflow.js` 与原件逐字节一致；`classflow-cloud.js` 中 2 处 v1.0 自带凭据字面量已替换为占位符（原件 md5 `b4965292293541ad6d5a9aab125405dd`，脱敏副本 md5 `c8e0f5a1b178e21134f130639cd25784`，逐项对照见 §2.2.1），仅作对照，未用于任何网络请求。
- 归档数据中学号单向假名化、姓名不入仓，RAW 映射不落盘；演示页的会话盐每次打开随机生成、仅存内存，但学号空间小且盐对页面使用者可见，**不具备生产级抗推导强度**，生产须用每课堂随机保密盐，`pseudonymize()` 已对缺盐/短学号返回 `warning`。
- 哈希在 Node 用 `crypto`、浏览器用 `crypto.subtle`，均为标准 API，无第三方依赖。

---

## 5. 与设计/测试文档的对应

- 设计依据：`04-详细设计.md`（DS-01~DS-10）。
- 测试证据：`06-测试报告.md` + `tests/test-results.json`。
- 变更记录：`../CHANGELOG.md`。
- AI 交互记录：`../08-AI交互过程证明.md`。
