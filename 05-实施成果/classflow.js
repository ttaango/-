/**
 * classflow.js —— ClassFlow 课堂互动系统（优化版 v1.1）
 * ------------------------------------------------------------------
 * 本文件在教师发放的 v1.0 模糊原型基线上做增量优化，聚焦三项必做改进：
 *   M1 名单导入健壮性：重复学号 / 非法学号 / 专业缺省 / 导入汇总（对应 FR-01~FR-05）
 *   M2 过程化数据入仓：假名化 + 六类数据 + manifest 校验和（对应 FR-06~FR-08）
 *   M3 教师身份改进：一次性课堂码 + SHA-256 加盐校验 + 审计（对应 FR-09~FR-10）
 *   A4 答题统计增强：选项分布 / 正确率 / CSV 导出 / 空状态（对应 FR-12 关联项）
 *   公平性：可复现的伪随机点名（seeded PRNG，对应加分项"公平性机制"）
 *
 * 说明：采用 UMD 封装，浏览器端挂载到 window.ClassFlow，Node 端可 require
 *       以便自动化测试（node --check / node tests/run-tests.js）复核。
 *       哈希在浏览器用 crypto.subtle.digest（异步），Node 端用 crypto（同步），
 *       统一暴露为 Promise 接口 sha256Hex()。
 *       本文件不含任何明文口令 / 令牌，凭据一律由调用方运行时传入。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ClassFlow = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ============================================================
   * 0. 通用工具
   * ============================================================ */

  // 运行时环境探测：Node 还是浏览器
  var isNode = (typeof process !== 'undefined' && process.versions && process.versions.node);

  /**
   * SHA-256 摘要，统一返回 Promise<string>（64 位十六进制）。
   * - Node：crypto.createHash（同步，包成 Promise）
   * - 浏览器：crypto.subtle.digest（原生异步）
   * 不引入第三方依赖，静态站点与测试环境均可运行。
   */
  function sha256Hex(text) {
    if (isNode) {
      var crypto = require('crypto');
      return Promise.resolve(crypto.createHash('sha256').update(String(text), 'utf8').digest('hex'));
    }
    var g = (typeof globalThis !== 'undefined') ? globalThis : this;
    var subtle = (g.crypto && g.crypto.subtle);
    if (subtle) {
      var data = new TextEncoder().encode(String(text));
      return subtle.digest('SHA-256', data).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      });
    }
    // 兜底：极简 FNV-1a（仅用于无 crypto 的离线预览；判定性一致，测试环境不会走到此分支）
    var h = 0x811c9dc5;
    var str = String(text);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return Promise.resolve(('00000000' + (h >>> 0).toString(16)).slice(-8).repeat(8).slice(0, 64));
  }

  /**
   * 计算字符串/对象的稳定校验和（用于 manifest 内容指纹）。
   * 对对象先做稳定序列化（键排序），保证同样内容得到同样的和。
   */
  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    var keys = Object.keys(value).sort();
    return '{' + keys.map(function (k) {
      return JSON.stringify(k) + ':' + stableStringify(value[k]);
    }).join(',') + '}';
  }

  return {
    isNode: isNode,
    sha256Hex: sha256Hex,
    stableStringify: stableStringify,

    /* ============================================================
     * 1. M1 名单导入健壮性（FR-01 ~ FR-05）
     * ============================================================ */

    /**
     * 解析名单文本（粘贴 / CSV / TSV / JSON）。
     * 支持首行为表头，自动按逗号 / 制表符 / 分号推断分隔符。
     * @param {string} raw 原始文本
     * @returns {{header:string[], rows:object[], format:string}}
     */
    parseRosterText: function (raw) {
      var text = String(raw || '').trim();
      if (!text) return { header: [], rows: [], format: 'empty' };

      // JSON 数组：直接返回对象数组，表头取并集
      if (text.charAt(0) === '[' || text.charAt(0) === '{') {
        var parsed;
        try {
          parsed = JSON.parse(text);
        } catch (e) {
          return { header: [], rows: [], format: 'invalid-json' };
        }
        var arr = Array.isArray(parsed) ? parsed : [parsed];
        var keys = [];
        arr.forEach(function (o) {
          Object.keys(o || {}).forEach(function (k) {
            if (keys.indexOf(k) === -1) keys.push(k);
          });
        });
        return { header: keys, rows: arr.map(function (o) { return Object.assign({}, o); }), format: 'json' };
      }

      var lines = text.split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });
      if (!lines.length) return { header: [], rows: [], format: 'empty' };

      var first = lines[0];
      var sep = ',';
      if (first.indexOf('\t') !== -1) sep = '\t';
      else if (first.indexOf(';') !== -1 && first.indexOf(',') === -1) sep = ';';

      // 推断首行是否为表头：含"学号/姓名/专业/id/name"等关键词
      var headCells = first.split(sep).map(function (c) { return c.trim(); });
      var headerKeywords = /学号|姓名|专业|班级|id|name|major|student|sno|xuehao/i;
      var hasHeader = headCells.some(function (c) { return headerKeywords.test(c); });

      var header = hasHeader ? headCells : headCells.map(function (_, idx) { return '第' + (idx + 1) + '列'; });
      var body = hasHeader ? lines.slice(1) : lines;
      var rows = body.map(function (line) {
        var cells = line.split(sep).map(function (c) { return c.trim(); });
        var obj = {};
        header.forEach(function (h, idx) { obj[h] = cells[idx] !== undefined ? cells[idx] : ''; });
        return obj;
      });
      return { header: header, rows: rows, format: (sep === '\t' ? 'tsv' : 'csv') };
    },

    /**
     * 根据表头推断列到标准字段的映射（FR-01）。
     */
    guessMapping: function (header) {
      var patterns = {
        studentId: /学号|sno|student.?id|编号|id/i,
        name: /姓名|name|名字/i,
        major: /专业|major|院系/i,
        className: /班级|class|班/i
      };
      var map = {};
      Object.keys(patterns).forEach(function (field) {
        for (var i = 0; i < header.length; i++) {
          if (patterns[field].test(header[i])) { map[field] = header[i]; break; }
        }
      });
      return map;
    },

    /**
     * 名单数据校验（M1 核心，FR-02~FR-04）。
     * 规则：
     *   - 学号必须是 8~12 位数字，否则判为非法（行号提示）
     *   - 学号重复时，保留首条，其余判为重复并跳过
     *   - 专业为空时填"未填写"并标记（不跳过）
     * @param {object[]} rows 已解析的行
     * @param {object} mapping 列映射
     * @returns {{valid:object[], skipped:object[], summary:object}}
     */
    validateRoster: function (rows, mapping) {
      mapping = mapping || {};
      var idCol = mapping.studentId || Object.keys(rows[0] || {})[0];
      var nameCol = mapping.name;
      var majorCol = mapping.major;
      var valid = [];
      var skipped = [];
      var seen = Object.create(null);

      rows.forEach(function (row, idx) {
        var lineNo = idx + 1; // 数据行从 1 计（与验收标准"第 7 行"口径一致）
        var rawId = String(row[idCol] == null ? '' : row[idCol]).trim();
        var reasons = [];

        if (!/^\d{8,12}$/.test(rawId)) {
          reasons.push('学号非法（应为 8–12 位数字，实际："' + rawId + '"）');
        } else if (seen[rawId]) {
          reasons.push('重复学号（首次出现在第 ' + seen[rawId] + ' 行）');
        }

        if (reasons.length) {
          skipped.push({ lineNo: lineNo, raw: row, reasons: reasons });
          return;
        }

        seen[rawId] = lineNo;
        var major = majorCol ? String(row[majorCol] == null ? '' : row[majorCol]).trim() : '';
        var filledMajor = major === '' ? '未填写' : major;
        valid.push({
          lineNo: lineNo,
          studentId: rawId,
          name: nameCol ? String(row[nameCol] == null ? '' : row[nameCol]).trim() : '',
          major: filledMajor,
          majorDefaulted: major === ''
        });
      });

      var summary = {
        total: rows.length,
        success: valid.length,
        skipped: skipped.length,
        majorDefaulted: valid.filter(function (r) { return r.majorDefaulted; }).length
      };
      return { valid: valid, skipped: skipped, summary: summary };
    },

    /**
     * 生成导入汇总文案（FR-05）。
     */
    importSummaryText: function (summary) {
      return '成功 ' + summary.success + ' 行 / 跳过 ' + summary.skipped +
        ' 行（共 ' + summary.total + ' 行）' +
        (summary.majorDefaulted ? '，专业缺省填「未填写」' + summary.majorDefaulted + ' 行' : '');
    },

    /* ============================================================
     * 2. M2 过程化数据入仓（FR-06 ~ FR-08）
     * ============================================================ */

    /**
     * 学号假名化与掩码（FR-08，隐私最小必要）。
     * student_ref = SHA256(学号 + '|' + 课堂盐)[0:12]，不可逆；
     * student_masked 仅显示前 4 后 2 位，如 2023****01。
     * @returns {Promise<{student_ref:string, student_masked:string}>}
     */
    pseudonymize: function (studentId, classroomSalt) {
      var id = String(studentId);
      var masked = id.length >= 6 ? id.slice(0, 4) + '****' + id.slice(-2) : '****';
      var self = this;
      return self.sha256Hex(id + '|' + (classroomSalt || '')).then(function (digest) {
        return { student_ref: digest.slice(0, 12), student_masked: masked };
      });
    },

    /**
     * 生成 manifest.json（FR-07）。
     * 含字段版本、生成时间、文件清单与每份文件的 SHA-256 校验和。
     * @param {object} files { 文件名: 内容对象 }
     */
    buildManifest: function (files, meta) {
      meta = meta || {};
      var self = this;
      var names = Object.keys(files).sort();
      return Promise.all(names.map(function (name) {
        return self.sha256Hex(self.stableStringify(files[name])).then(function (sum) {
          return {
            path: name,
            bytes: Buffer.byteLength ? Buffer.byteLength(self.stableStringify(files[name]), 'utf8')
              : self.stableStringify(files[name]).length,
            sha256: sum
          };
        });
      })).then(function (entries) {
        return {
          schemaVersion: meta.schemaVersion || '1.1',
          classroomId: meta.classroomId || 'DEMO2026001',
          generatedAt: meta.generatedAt || new Date().toISOString(),
          fileCount: entries.length,
          privacy: {
            pseudonymized: true,
            rawIdStored: false,
            nameStored: false,
            note: '学号经 SHA-256 加盐假名化，姓名不入仓；RAW 映射仅存本地'
          },
          files: entries
        };
      });
    },

    /**
     * 归档整个课堂（FR-06）：把六类过程数据 + manifest 组织成待入仓的文件对象。
     * 输入数据集里的学生记录应已含 studentId，本函数统一做假名化，确保明文不落盘。
     * @param {string} classroomId 课堂号（须为测试课堂号，禁止生产数据）
     * @param {object} datasets {roster, attendance, danmaku, questions, answers, stats, audit}
     * @param {string} salt 课堂盐（由教师端运行时生成，不落盘）
     * @returns {Promise<{files:object, manifest:object}>}
     */
    archiveClassroom: function (classroomId, datasets, salt) {
      var self = this;
      datasets = datasets || {};
      var base = 'classrooms/' + classroomId + '/';
      var roster = datasets.roster || [];
      // 假名化名单：无明文学号、无姓名
      return Promise.all(roster.map(function ( stu) {
        return self.pseudonymize(stu.studentId, salt).then(function (p) {
          return { student_ref: p.student_ref, student_masked: p.student_masked, major: stu.major || '未填写' };
        });
      })).then(function (anonRoster) {
        var files = {};
        files[base + 'roster.json'] = { classroomId: classroomId, count: anonRoster.length, records: anonRoster };
        files[base + 'attendance.json'] = datasets.attendance || { classroomId: classroomId, records: [] };
        files[base + 'danmaku.json'] = datasets.danmaku || { classroomId: classroomId, records: [] };
        files[base + 'questions.json'] = datasets.questions || { classroomId: classroomId, records: [] };
        files[base + 'answers.json'] = datasets.answers || { classroomId: classroomId, records: [] };
        files[base + 'stats.json'] = datasets.stats || { classroomId: classroomId, records: [] };
        files[base + 'audit.json'] = datasets.audit || { classroomId: classroomId, records: [] };
        return self.buildManifest(files, { classroomId: classroomId }).then(function (manifest) {
          files[base + 'manifest.json'] = manifest;
          return { files: files, manifest: manifest };
        });
      });
    },

    /* ============================================================
     * 3. M3 教师身份改进（FR-09 ~ FR-10）
     * ============================================================ */

    /**
     * 生成一次性课堂码并记录其哈希（FR-09）。
     * 服务端/受控环境保存哈希，前端只拿一次性码；比对在哈希域进行，源码无明文。
     * @returns {Promise<{code:string, hash:string}>}
     */
    issueTeacherCode: function (salt) {
      // 用时间戳 + 随机串生成一次性码；测试可注入 salt 使其确定
      var g = (typeof globalThis !== 'undefined') ? globalThis : this;
      var entropy = (g.crypto && g.crypto.randomUUID)
        ? g.crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
      var code = 'CF-' + String(entropy).toUpperCase();
      return this.sha256Hex(code + '|' + (salt || '')).then(function (hash) {
        return { code: code, hash: hash, used: false };
      });
    },

    /**
     * 校验教师课堂码（哈希域比对，恒定时间比较思路）。
     * @param {string} input 用户输入的课堂码
     * @param {string} salt 课堂盐
     * @param {string} expectedHash 预先登记的一次性码哈希
     * @returns {Promise<{ok:boolean, reason:string}>}
     */
    checkTeacherCode: function (input, salt, expectedHash) {
      if (!input) return Promise.resolve({ ok: false, reason: 'empty' });
      return this.sha256Hex(String(input) + '|' + (salt || '')).then(function (hash) {
        // 逐字符异或累积，避免早退造成的时序差异（教学演示级恒定时间比较）
        var diff = 0;
        var a = hash, b = String(expectedHash || '');
        var len = Math.max(a.length, b.length);
        for (var i = 0; i < len; i++) {
          diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
        }
        return { ok: diff === 0 && b.length === 64, reason: diff === 0 ? 'ok' : 'mismatch' };
      });
    },

    /**
     * 写审计记录（FR-10）。操作者用假名，不记录明文凭据。
     */
    writeAudit: function (actorRef, action, detail) {
      return {
        ts: new Date().toISOString(),
        actor_ref: actorRef || 'anonymous',
        action: action,
        detail: detail || '',
        result: 'recorded'
      };
    },

    /* ============================================================
     * 4. A4 答题统计增强（FR-12 关联项 / 加分项）
     * ============================================================ */

    /**
     * 统计每题各选项人数、占比、正确率；无作答返回空状态。
     * @param {object[]} answers [{questionId, studentRef, option}]
     * @param {object} question {id, options:[{key,text,correct}], correctKey}
     */
    computeStats: function (answers, question) {
      question = question || {};
      var options = question.options || [];
      var subset = (answers || []).filter(function (a) {
        return a && (!question.id || a.questionId === question.id);
      });
      var counts = {};
      options.forEach(function (o) { counts[o.key] = 0; });
      subset.forEach(function (a) {
        if (counts[a.option] === undefined) counts[a.option] = 0;
        counts[a.option] += 1;
      });
      var total = subset.length;
      var distribution = Object.keys(counts).map(function (key) {
        return {
          key: key,
          count: counts[key],
          percent: total ? Math.round(counts[key] / total * 1000) / 10 : 0
        };
      });
      var correctKey = question.correctKey || (options.find(function (o) { return o.correct; }) || {}).key;
      var correctCount = correctKey ? (counts[correctKey] || 0) : 0;
      return {
        questionId: question.id || 'Q?',
        total: total,
        empty: total === 0,
        distribution: distribution,
        correctKey: correctKey || null,
        correctCount: correctCount,
        correctRate: total ? Math.round(correctCount / total * 1000) / 10 : 0
      };
    },

    /**
     * 统计结果导出 CSV（FR-12）。
     */
    statsToCsv: function (stats) {
      var lines = ['question_id,option,count,percent,correct_key,correct_rate'];
      stats.forEach(function (s) {
        if (s.empty) {
          lines.push([s.questionId, 'NO_ANSWER', 0, 0, s.correctKey || '', 0].join(','));
        } else {
          s.distribution.forEach(function (d) {
            lines.push([s.questionId, d.key, d.count, d.percent, s.correctKey || '', s.correctRate].join(','));
          });
        }
      });
      return '\ufeff' + lines.join('\r\n'); // BOM 便于 Excel 正确识别中文
    },

    /* ============================================================
     * 5. 公平性：可复现的伪随机点名（加分项）
     * ============================================================ */

    /**
     * mulberry32 —— 带种子的确定性 PRNG，同一 seed 必得同一序列，可复现、可审计。
     */
    mulberry32: function (seed) {
      var a = seed >>> 0;
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },

    /**
     * 可复现随机点名：输入学生假名数组与整数种子，返回不重复抽样。
     * @returns {string[]}
     */
    randomRollCall: function (studentRefs, seed, count) {
      var rand = this.mulberry32(seed);
      var pool = (studentRefs || []).slice();
      // Fisher-Yates 洗牌（确定性）
      for (var i = pool.length - 1; i > 0; i--) {
        var j = Math.floor(rand() * (i + 1));
        var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
      }
      return pool.slice(0, Math.min(count || 1, pool.length));
    }
  };
});
