# 05　实施成果说明

> ClassFlow v1.1 · 阶段五成果（D5）。本目录包含可运行源码、自动化测试、归档样例与现场演示页。

---

## 1. 目录结构

```
05-实施成果/
├── baseline-v1.0/                  # 教师发放的真实 v1.0 源码（原样保留，md5 与原件一致）
│   ├── classflow.js                # v1.0 主文件（1143 行，名单/考勤/上传/弹幕/练习）
│   └── classflow-cloud.js          # v1.0 云端数据层（208 行，15 方法 + 2 秒轮询）
├── index.html                      # 现场演示页（双击即可在浏览器打开）
├── config.local.js.example         # 受控端本地配置模板（不含凭据；实际 config.local.js 被 .gitignore 排除）
├── classflow.js                    # 优化版 = v1.0 全文（2 处 Node 兼容守卫 + 头注释）+ 增量层（ClassFlowQA，1603 行）
├── classflow-cloud.js              # 优化版 = v1.0 全文（头注释 + 凭据运行时注入）+ 增量层（ClassFlowCloudQA，418 行）
├── tests/
│   ├── run-tests.js                # 自动化测试（24 条：TC-01~18 + RG-01~06 v1.0 回归）
│   └── test-results.json           # 真实运行输出（24/24 通过）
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

预期输出：24 条用例全部 `[PASS]`（18 条功能用例 + 6 条 v1.0 基线回归），汇总"总数 24 | 通过 24 | 失败 0"，并刷新 `tests/test-results.json` 与归档样例文件。RG-01~06 在 vm 模拟浏览器环境加载优化版，真实调用 v1.0 原接口并触发 DOM 弹窗，验证名单解析、列映射、名单 JSON、云端 15 方法、五类 DOM 入口完整保留。

### 2.2.1 基线真实性复核（可选）

```bash
md5sum baseline-v1.0/classflow.js baseline-v1.0/classflow-cloud.js
# 应与教师发放原件一致：adad0a033c750bed3681346de0302c65 / b4965292293541ad6d5a9aab125405dd
wc -l 05-实施成果/classflow.js 05-实施成果/classflow-cloud.js
# 应为 1603 / 415（下载后先核对行数，避免限流导致截断文件）
```

### 2.2.2 归档校验和独立复核

```bash
cd 05-实施成果/classrooms/DEMO2026001
sha256sum roster.json attendance.json danmaku.json questions.json answers.json stats.json audit.json
# 7 条哈希与 manifest.json 逐条一致（manifest.checksumBasis = pretty-json-2-space-utf8）
```

### 2.2.3 与 v1.0 的衔接方式

优化版采用"**真实 v1.0 全文（仅 2 处 Node 兼容守卫 + 新增文件头注释；交付版云端凭据改为运行时注入）+ 文末增量层**"结构：v1.0 的全部函数与接口保留在文件上半部分（浏览器端 `window.ClassFlow` / `window.ClassFlowCloud`），Week15/16 的增量优化挂载在独立命名空间 `window.ClassFlowQA` / `window.ClassFlowCloudQA`，二者并存、互不覆盖。`node --check` 兼容守卫仅在 Node 测试环境生效，浏览器行为与 v1.0 一致；教师发放的原件逐字节保存在 `baseline-v1.0/` 供对照。

### 2.3 现场演示

直接双击 `index.html`（或用浏览器打开）。页面分六区，按钮均调用真实模块函数：

1. **名单质量**：粘贴名单 →「校验并预览」→ 看重复/非法/缺省标注与汇总；
2. **脱敏入仓**：「模拟归档本堂数据」→ 看七类过程数据 + manifest（共 8 文件）清单与脱敏名单；
3. **身份可信**：「签发课堂码」→「校验身份」/「尝试错误码」→ 看哈希域校验结果；
4. **课堂互动与可靠性**：「进入课堂互动模拟（学生 / 教师）」→ 切换学生端发弹幕、教师端发布题目与隐藏弹幕、学生端答题（含防重复约束）、教师端看统计；纯本地内存 mock，不联网、不写云端。「演示去重」→ 看首次拉取 2 条、再次拉取 0 条（去重生效）；
5. **统计与点名**：「计算统计」/「导出 CSV」/「抽取 3 名」→ 看占比、正确率与可复现序列；
6. **交付说明**：文件清单与复核命令。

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
- 源码、文档、演示页**不含任何明文口令、密钥形态字符串或 GitHub 令牌**；`CFG.teacherCode` 与 `CFG.publishableKey` 均为运行时注入（默认 `null`），受控端配置模板见 `config.local.js.example`，真实 `config.local.js` 已由 `.gitignore` 排除。
- 教师发放的 v1.0 原件原样保留在 `baseline-v1.0/` 作基线证据，其中含课程公开配置与演示口令常量，仅作逐字节对照，未用于任何网络请求，不计入交付版扫描口径。
- 归档数据中学号单向假名化、姓名不入仓，RAW 映射不落盘；**演示盐公开固定且学号空间小，不具备生产级抗推导强度**，生产须用每课堂随机保密盐，`pseudonymize()` 已对缺盐/短学号返回 `warning`。
- 哈希在 Node 用 `crypto`、浏览器用 `crypto.subtle`，均为标准 API，无第三方依赖。

---

## 5. 与设计/测试文档的对应

- 设计依据：`04-详细设计.md`（DS-01~DS-10）。
- 测试证据：`06-测试报告.md` + `tests/test-results.json`。
- 变更记录：`../CHANGELOG.md`。
- AI 交互记录：`../08-AI交互过程证明.md`。
