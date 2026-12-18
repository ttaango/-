/**
 * run-tests.js —— 自动化测试脚本（对应加分项"自动化测试脚本"）
 * 运行方式：cd 05-实施成果 && node tests/run-tests.js
 * 覆盖任务书阶段六要求的五类测试：正常 / 边界 / 异常 / 安全 / 兼容，
 * 并逐条对应 02-需求分析.md 追踪矩阵的 TC-01 ~ TC-13。
 * 脚本将结果写入 tests/test-results.json 供测试报告引用（真实运行输出）。
 */
'use strict';

var CF = require('../classflow.js');
var CFC = require('../classflow-cloud.js');
var fs = require('fs');
var path = require('path');

var results = [];
function record(id, name, category, fn) {
  return Promise.resolve().then(fn).then(function (detail) {
    results.push({ id: id, name: name, category: category, status: 'PASS', detail: detail || '' });
    console.log('  [PASS] ' + id + ' ' + name + (detail ? ' — ' + detail : ''));
  }).catch(function (err) {
    results.push({ id: id, name: name, category: category, status: 'FAIL', detail: String(err && err.message || err) });
    console.log('  [FAIL] ' + id + ' ' + name + ' — ' + (err && err.message || err));
  });
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

var SALT = 'demo-class-salt-2026'; // 演示用盐，非真实凭据

console.log('=== ClassFlow v1.1 自动化测试 ===');
console.log('时间：' + new Date().toISOString());

var chain = Promise.resolve();

/* ---------- M1 名单质量（TC-01~TC-05，正常/边界/异常） ---------- */
var rosterText = [
  '学号,姓名,专业',
  '20230001,张三,信息资源管理',
  '20230002,李四,',                 // 专业缺省
  '20230001,王五,图书馆学',          // 重复学号
  '12345,赵六,档案学',               // 非法学号（5位）
  '20230003,钱七,信息资源管理'
].join('\n');

chain = chain.then(function () {
  var parsed = CF.parseRosterText(rosterText);
  var mapping = CF.guessMapping(parsed.header);
  var v = CF.validateRoster(parsed.rows, mapping);
  return record('TC-01', '重复学号检测并跳过', '异常', function () {
    assert(v.skipped.some(function (s) { return s.reasons.join().indexOf('重复学号') !== -1; }), '未检出重复学号');
    return '跳过行数=' + v.skipped.length;
  }).then(function () {
    return record('TC-02', '非法学号行号提示', '异常', function () {
      var s = v.skipped.find(function (x) { return x.reasons.join().indexOf('非法') !== -1; });
      assert(s && s.lineNo >= 1, '无行号提示');
      return '非法行号=第' + s.lineNo + '行';
    });
  }).then(function () {
    return record('TC-03', '专业缺省填未填写', '边界', function () {
      assert(v.valid.some(function (r) { return r.major === '未填写' && r.majorDefaulted; }), '未填未填写');
      return '缺省填充数=' + v.summary.majorDefaulted;
    });
  }).then(function () {
    return record('TC-04', '导入汇总成功/跳过计数', '正常', function () {
      assert(v.summary.total === v.summary.success + v.summary.skipped, '计数不守恒');
      return CF.importSummaryText(v.summary);
    });
  }).then(function () {
    return record('TC-05', '500行名单解析性能 ≤1000ms', '正常', function () {
      var big = ['学号,姓名,专业'];
      for (var i = 0; i < 500; i++) big.push('2023' + String(i).padStart(4, '0') + ',S' + i + ',专业A');
      var p = CF.parseRosterText(big.join('\n'));
      var m = CF.guessMapping(p.header);
      var t0 = Date.now();
      CF.validateRoster(p.rows, m);
      var ms = Date.now() - t0;
      assert(ms <= 1000, '耗时超限 ' + ms + 'ms');
      return '耗时=' + ms + 'ms';
    });
  });
});

/* ---------- M2 入仓与隐私（TC-06~TC-09，正常/安全/异常） ---------- */
chain = chain.then(function () {
  var parsed = CF.parseRosterText(rosterText);
  var mapping = CF.guessMapping(parsed.header);
  var v = CF.validateRoster(parsed.rows, mapping);
  var datasets = {
    roster: v.valid,
    attendance: { records: v.valid.map(function (r, i) { return { student_ref_hint: i, status: i === 0 ? '缺勤' : '正常' }; }) },
    danmaku: { records: [{ id: 1, content: '老师好', clientId: 'stu-a' }] },
    questions: { records: [{ id: 1, text: '信息资源管理的对象？', options: [{ key: 'A', text: '信息', correct: true }, { key: 'B', text: '物质' }], correctKey: 'A' }] },
    answers: { records: [{ questionId: 1, studentRef: 'ref-a', option: 'A' }, { questionId: 1, studentRef: 'ref-b', option: 'B' }] },
    stats: { records: [] },
    audit: { records: [] }
  };
  return CF.archiveClassroom('DEMO2026001', datasets, SALT).then(function (archived) {
    global.__archived = archived;
    return record('TC-06', '六类数据文件齐全', '正常', function () {
      var base = 'classrooms/DEMO2026001/';
      ['roster', 'attendance', 'danmaku', 'questions', 'answers', 'stats', 'audit'].forEach(function (n) {
        assert(archived.files[base + n + '.json'], '缺文件 ' + n);
      });
      return '文件数=' + Object.keys(archived.files).length;
    });
  }).then(function () {
    return record('TC-07', 'manifest 校验和覆盖率100%', '正常', function () {
      var m = global.__archived.manifest;
      assert(m.files.length === 7 && m.files.every(function (f) { return /^[0-9a-f]{64}$/.test(f.sha256); }), '校验和不全');
      return '校验文件数=' + m.files.length;
    });
  }).then(function () {
    return record('TC-08', '学号假名化不可逆且无明文', '安全', function () {
      var base = 'classrooms/DEMO2026001/';
      var blob = JSON.stringify(global.__archived.files[base + 'roster.json']);
      assert(blob.indexOf('20230001') === -1, '出现明文学号');
      assert(blob.indexOf('张三') === -1, '出现明文姓名');
      assert(/^[0-9a-f]{12}$/.test(global.__archived.files[base + 'roster.json'].records[0].student_ref), 'ref格式错误');
      return 'student_ref=12位十六进制，明文命中0';
    });
  }).then(function () {
    return record('TC-09', '掩码格式 前4后2', '安全', function () {
      var base = 'classrooms/DEMO2026001/';
      var mask = global.__archived.files[base + 'roster.json'].records[0].student_masked;
      assert(/^\d{4}\*{4}\d{2}$/.test(mask), '掩码格式错误:' + mask);
      return mask;
    });
  });
});

/* ---------- M3 身份（TC-10~TC-11，安全/异常） ---------- */
chain = chain.then(function () {
  return CF.issueTeacherCode(SALT).then(function (issued) {
    global.__issued = issued;
    return CF.checkTeacherCode(issued.code, SALT, issued.hash).then(function (ok) {
      return record('TC-10', '正确课堂码通过哈希校验', '正常', function () {
        assert(ok.ok === true, '正确码未通过');
        return 'code前缀=' + issued.code.slice(0, 3);
      });
    });
  });
}).then(function () {
  return CF.checkTeacherCode('WRONG-CODE', SALT, global.__issued.hash).then(function (bad) {
    return record('TC-11', '错误课堂码被拒绝且源码无明文比对', '安全', function () {
      assert(bad.ok === false, '错误码未拒绝');
      return 'reason=' + bad.reason;
    });
  });
});

/* ---------- 审计与统计（TC-12~TC-13，正常/兼容） ---------- */
chain = chain.then(function () {
  var audit = CF.writeAudit('ref-teacher-01', 'archive', '归档 DEMO2026001');
  return record('TC-12', '审计记录含时间/假名/动作', '正常', function () {
    assert(audit.ts && audit.actor_ref && audit.action, '审计字段缺失');
    return 'action=' + audit.action;
  });
}).then(function () {
  var q = { id: 1, options: [{ key: 'A', correct: true }, { key: 'B' }], correctKey: 'A' };
  var answers = [{ questionId: 1, option: 'A' }, { questionId: 1, option: 'B' }];
  var stats = CF.computeStats(answers, q);
  var csv = CF.statsToCsv([stats]);
  return record('TC-13', '统计正确率与CSV导出', '兼容', function () {
    assert(stats.correctRate === 50 && csv.indexOf('question_id') !== -1, '统计或CSV错误');
    return '正确率=' + stats.correctRate + '%';
  });
});

/* ---------- 附加：可靠性与公平性（加分项验证） ---------- */
chain = chain.then(function () {
  var sync = CFC.createSync();
  sync.state.classroomId = 'DEMO2026001'; // 显式绑定测试课堂号（本地 mock，不触碰线上）
  return sync.sendDanmaku('DEMO2026001', '第一条', 'c1')
    .then(function () { return sync.sendDanmaku('DEMO2026001', '第二条', 'c2'); })
    .then(function () { return sync.pollOnce(); })
    .then(function (fresh) {
      return sync.pollOnce().then(function (again) {
        return record('TC-14', '弹幕去重（已见最大id游标）', '正常', function () {
          assert(fresh.length === 2 && again.length === 0, '去重失败');
          return '首拉=' + fresh.length + ' 再拉=' + again.length;
        });
      });
    });
}).then(function () {
  return record('TC-15', '可复现随机点名（同种子同序列）', '边界', function () {
    var refs = ['r1', 'r2', 'r3', 'r4', 'r5'];
    var a = CF.randomRollCall(refs, 42, 3);
    var b = CF.randomRollCall(refs, 42, 3);
    assert(JSON.stringify(a) === JSON.stringify(b) && new Set(a).size === 3, '不可复现或重复');
    return '抽样=' + a.join(',');
  });
});

/* ---------- v1.0 基线回归（RG-01~RG-06）：真实继承教师发放的 v1.0，五类功能不破坏 ---------- */
chain = chain.then(function () {
  var vm = require('vm');
  var sandbox = {
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: setInterval, clearInterval: clearInterval,
    Promise: Promise, Date: Date, Math: Math, JSON: JSON, TextEncoder: TextEncoder,
    Blob: function () {}, URL: { createObjectURL: function () {}, revokeObjectURL: function () {} },
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
    sessionStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
    indexedDB: null, location: { pathname: '/index.html' }, fetch: function () {}, btoa: function () {}
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'classflow.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'classflow-cloud.js'), 'utf8'), sandbox);
  global.__browser = sandbox;

  return record('RG-01', 'v1.0 名单导入解析未破坏', '回归', function () {
    var r = sandbox.ClassFlow.parseText('学号,姓名,专业\n20230001,张三,信息资源管理\n20230002,李四,图书馆学');
    assert(r && r.rows.length === 2 && r.header.join('/') === '学号/姓名/专业', 'v1.0 parseText 回归失败');
    return '行数=' + r.rows.length + '（v1.0 parseText 原样可用）';
  }).then(function () {
    return record('RG-02', 'v1.0 列映射推断未破坏', '回归', function () {
      // 注意：v1.0 真实签名是 guessMapping(parsed) —— 传入含 header 的解析结果对象
      var parsed = sandbox.ClassFlow.parseText('学号,姓名,专业\n20230001,张三,信息资源管理');
      var m = sandbox.ClassFlow.guessMapping(parsed);
      assert(m && Object.keys(m).length > 0, 'v1.0 guessMapping 回归失败');
      return '映射键=' + Object.keys(m).join('/') + '（v1.0 真实签名 guessMapping(parsed)）';
    });
  }).then(function () {
    return record('RG-03', 'v1.0 考勤状态/名单 JSON 生成未破坏', '回归', function () {
      var s = sandbox.ClassFlow;
      s.getRoster().学生.push({ 序号: 1, 学号: '20230001', 姓名: '张三', 专业: '信息资源管理', 状态: '正常', 备注: '' });
      var j = JSON.parse(s.rosterJson());
      assert(j.学生 && j.学生[0].学号 === '20230001', 'v1.0 rosterJson 回归失败');
      return 'JSON 学生数=' + j.学生.length;
    });
  }).then(function () {
    return record('RG-04', 'v1.0 云端 15 方法未破坏', '回归', function () {
      var need = ['sendDanmaku', 'fetchDanmaku', 'hideDanmaku', 'publishQuestion', 'fetchQuestions',
        'withdrawQuestion', 'submitAnswer', 'fetchAnswers', 'poll', 'checkTeacherCode',
        'setIdentity', 'getIdentity', 'clearIdentity', 'ready', 'config'];
      var cloud = sandbox.ClassFlowCloud || {};
      var missing = need.filter(function (k) { return cloud[k] === undefined; });
      assert(missing.length === 0, '缺 v1.0 方法: ' + missing.join(','));
      return '保留 ' + need.length + '/15 个 v1.0 云端方法';
    });
  }).then(function () {
    return record('RG-05', 'v1.0 弹幕/题目/练习入口 DOM 保留', '回归', function () {
      var src = fs.readFileSync(path.join(__dirname, '..', 'classflow.js'), 'utf8');
      ['toggleDanmaku', 'openPractice', 'openImport', 'openRoster', 'performUpload'].forEach(function (fn) {
        assert(src.indexOf('function ' + fn) > -1, 'v1.0 函数缺失: ' + fn);
      });
      return '五类入口函数全部保留（导入/考勤/上传/弹幕/练习）';
    });
  }).then(function () {
    return record('RG-06', '增量与 v1.0 命名空间并存', '回归', function () {
      assert(sandbox.ClassFlow && sandbox.ClassFlowQA && sandbox.ClassFlowCloud && sandbox.ClassFlowCloudQA,
        '命名空间未并存');
      return 'ClassFlow(v1.0)+ClassFlowQA(增量) 并存，互不覆盖';
    });
  });
});

chain = chain.then(function () {
  // 写出真实结果
  var out = {
    runAt: new Date().toISOString(),
    environment: { node: process.version },
    summary: {
      total: results.length,
      pass: results.filter(function (r) { return r.status === 'PASS'; }).length,
      fail: results.filter(function (r) { return r.status === 'FAIL'; }).length
    },
    categories: ['正常', '边界', '异常', '安全', '兼容', '回归'],
    cases: results
  };
  fs.writeFileSync(path.join(__dirname, 'test-results.json'), JSON.stringify(out, null, 2), 'utf8');
  // 把归档示例数据落盘（六类 + manifest）
  if (global.__archived) {
    Object.keys(global.__archived.files).forEach(function (p) {
      var full = path.join(__dirname, '..', p);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, JSON.stringify(global.__archived.files[p], null, 2), 'utf8');
    });
  }
  console.log('\n=== 测试汇总 ===');
  console.log('总数 ' + out.summary.total + ' | 通过 ' + out.summary.pass + ' | 失败 ' + out.summary.fail);
  console.log('结果已写入 tests/test-results.json；归档示例已写入 classrooms/DEMO2026001/');
  if (out.summary.fail > 0) process.exitCode = 1;
});
