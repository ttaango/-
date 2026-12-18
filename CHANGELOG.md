# CHANGELOG · ClassFlow v1.0 → v1.1

> 本文件按任务书阶段五"任务 C：版本管理与数据留存"要求，记录改动文件、改动原因、验证命令与结果。
> 所有改动均为增量优化，未推翻 v1.0 五类既有功能（名单导入、考勤标记、上传、弹幕、练习）。

---

## [1.1.0] — 2026-12-18 — 阶段五实施成果

### 新增（Added）

| 文件 | 改动原因 | 对应需求/改进 |
| --- | --- | --- |
| `05-实施成果/classflow.js` | 实现名单校验、假名化、入仓、身份哈希、统计增强、公平点名 | M1/M2/M3、FR-01~12、A4 |
| `05-实施成果/classflow-cloud.js` | 云端互动可靠性适配层：去重、降级、补拉、单定时器 | FR-11/12、NFR-05 |
| `05-实施成果/index.html` | 可现场演示的静态页面，直接调用真实模块函数 | 阶段五成果展示 |
| `05-实施成果/tests/run-tests.js` | 15 条自动化测试，覆盖正常/边界/异常/安全/兼容五类 | 阶段六、加分项 |
| `05-实施成果/classrooms/DEMO2026001/*.json` | 六类过程数据 + manifest 归档样例 | FR-06/07、加分项入仓 |
| `04-详细设计.md` | 数据/时序/界面/安全与公平性详细设计 | D4 |

### 改动原因详解

- **P2 名单质量失控** → `parseRosterText()`/`validateRoster()` 增加重复学号、8–12 位格式、专业缺省三类校验，给出行号与汇总（FR-02~05）。
- **P1/P5 数据不留痕** → `archiveClassroom()`/`buildManifest()` 把六类过程数据以 JSON + 校验和纳入仓库，学号假名化（FR-06~08）。
- **P3 伪鉴权** → `issueTeacherCode()`/`checkTeacherCode()` 用一次性课堂码 + SHA-256 加盐哈希替代明文口令比对（FR-09/10）。
- **P4 同步不可靠** → `createSync()` 以游标去重、连续失败降级、可见补拉、单定时器守卫（FR-11/12）。
- **P6 统计弱/公平性** → `computeStats()`/`statsToCsv()`/`randomRollCall()` 增强统计与可复现点名（FR-12、公平机制）。

### 验证命令与结果（真实执行）

```bash
$ cd 05-实施成果

$ node --check classflow.js          # 通过（exit 0）
$ node --check classflow-cloud.js    # 通过（exit 0）
$ node --check tests/run-tests.js    # 通过（exit 0）

$ node tests/run-tests.js
=== 测试汇总 ===
总数 15 | 通过 15 | 失败 0
结果已写入 tests/test-results.json；归档示例已写入 classrooms/DEMO2026001/

$ grep -rniE "isad-teacher-2026|ghp_|ghu_|github_pat_|password\s*=" .   # 无命中（无明文凭据）
$ grep -rl "20230001\|张三" classrooms/                                   # 无命中（归档无明文个人信息）
```

详细执行记录见 `06-测试报告.md`，机器可读结果见 `05-实施成果/tests/test-results.json`。

### 兼容性确认

- v1.0 五类既有功能未被删除或改写，本成果为独立模块 + 静态演示页，不修改线上生产分支。
- 双文件 `node --check` 通过；浏览器端 `window.ClassFlow` / `window.ClassFlowCloud` 正常挂载，页面实测渲染与交互正常。
- 无遗留调试输出（演示页输出均为有意展示的核验信息）；关键逻辑有中文注释。

---

## [1.0.0] — Week 14 — 基线文档

- `01-规划与可行性.md`、`02-需求分析.md`、`03-总体设计.md`：完成问题定义与分析阶段（阶段一至三）。
- 以教师发放的 ClassFlow v1.0 模糊原型为代码基线，未改动线上生产分支。
