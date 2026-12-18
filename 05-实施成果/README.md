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
├── classflow.js                    # 优化版 = v1.0 全文 + 增量层（ClassFlowQA）
├── classflow-cloud.js              # 优化版 = v1.0 全文 + 增量层（ClassFlowCloudQA）
├── tests/
│   ├── run-tests.js                # 自动化测试（21 条：TC-01~15 + RG-01~06 v1.0 回归）
│   └── test-results.json           # 真实运行输出（21/21 通过）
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

预期输出：21 条用例全部 `[PASS]`（15 条功能用例 + 6 条 v1.0 基线回归），汇总"总数 21 | 通过 21 | 失败 0"，并刷新 `tests/test-results.json` 与归档样例文件。RG-01~06 会在 vm 模拟浏览器环境加载优化版，验证教师发放的 v1.0 原接口（名单解析、列映射、名单 JSON、云端 15 方法、五类 DOM 入口）完整保留。

### 2.2.1 基线真实性复核（可选）

```bash
md5sum baseline-v1.0/classflow.js baseline-v1.0/classflow-cloud.js
# 应与教师发放原件一致：adad0a033c750bed3681346de0302c65 / b4965292293541ad6d5a9aab125405dd
```

### 2.2.2 与 v1.0 的衔接方式

优化版采用"**真实 v1.0 全文 + 文末增量层**"结构：v1.0 的全部函数与接口原样保留在文件上半部分（浏览器端 `window.ClassFlow` / `window.ClassFlowCloud`），Week15/16 的增量优化挂载在独立命名空间 `window.ClassFlowQA` / `window.ClassFlowCloudQA`，二者并存、互不覆盖。`node --check` 兼容守卫仅在 Node 测试环境生效，浏览器行为与 v1.0 完全一致。

### 2.3 现场演示

直接双击 `index.html`（或用浏览器打开）。页面分六区，按钮均调用真实模块函数：

1. **名单质量**：粘贴名单 →「校验并预览」→ 看重复/非法/缺省标注与汇总；
2. **脱敏入仓**：「模拟归档本堂数据」→ 看六类文件清单、manifest 与脱敏名单；
3. **身份可信**：「签发课堂码」→「校验身份」/「尝试错误码」→ 看哈希域校验结果；
4. **弹幕可靠性**：「演示去重」→ 看首次拉取 2 条、再次拉取 0 条（去重生效）；
5. **统计与点名**：「计算统计」/「导出 CSV」/「抽取 3 名」→ 看占比、正确率与可复现序列；
6. **交付说明**：文件清单与复核命令。

---

## 3. 关键实现说明

| 改进 | 关键落点（函数） | 说明 |
| --- | --- | --- |
| M1 名单健壮性 | `parseRosterText` / `guessMapping` / `validateRoster` / `importSummaryText` | CSV/TSV/JSON 解析、列映射推断、重复/格式/缺省校验、行号与汇总 |
| M2 数据入仓 | `pseudonymize` / `buildManifest` / `archiveClassroom` | 假名化 + 稳定序列化校验和 + 六类数据一次归档 |
| M3 身份可信 | `issueTeacherCode` / `checkTeacherCode` / `writeAudit` | 一次性码 + SHA-256 加盐哈希域比对 + 审计 |
| A4 统计增强 | `computeStats` / `statsToCsv` | 选项占比、正确率、空状态、带 BOM 的 CSV |
| 可靠同步 | `createSync`（`classflow-cloud.js`） | 游标去重、连续失败降级、可见补拉、单定时器守卫 |
| 公平点名 | `randomRollCall` / `mulberry32` | 带种子确定性 PRNG + Fisher-Yates，可复现 |

---

## 4. 数据边界与安全声明

- 所有演示与测试使用**测试课堂号 DEMO2026001** 与本地 mock transport，**未对线上云端生产数据执行任何写入/删除**（遵守任务书 1.2 第 3 条）。
- 源码、文档、演示页**不含任何明文口令或 GitHub 令牌**；课堂盐为演示值，非真实凭据。
- 归档数据中学号假名化、姓名不入仓，RAW 映射不落盘（遵守隐私最小必要原则）。
- 哈希在 Node 用 `crypto`、浏览器用 `crypto.subtle`，均为标准 API，无第三方依赖。

---

## 5. 与设计/测试文档的对应

- 设计依据：`04-详细设计.md`（DS-01~DS-10）。
- 测试证据：`06-测试报告.md` + `tests/test-results.json`。
- 变更记录：`../CHANGELOG.md`。
- AI 交互记录：`../08-AI交互过程证明.md`。
