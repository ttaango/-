/**
 * classflow-cloud.js —— 云端互动可靠性增强（A2 / FR-11 / FR-12）
 * ------------------------------------------------------------------
 * 在 v1.0 三表（cf_danmaku / cf_questions / cf_answers）之上补齐：
 *   1) 以"已见最大 id"为游标做消息去重（FR-11）
 *   2) 连续失败降级提示并停止空转（FR-11 / NFR-05）
 *   3) 窗口重新可见时补拉一次（FR-11）
 *   4) 单一定时器守卫，避免定时器叠加（NFR-05）
 *
 * 说明：本项目严禁写线上云端生产数据。本文件为"可靠性适配层"，封装
 *       8 个云端方法（委托给注入的 transport），可对接 v1.0 真实实现，
 *       也可在测试中用本地 mock transport。默认 mock 不触碰任何线上环境。
 *       UMD 封装，浏览器 / Node 均可运行与测试。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ClassFlowCloud = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var POLL_INTERVAL = 2000;      // 轮询间隔（ms），与 v1.0 一致
  var MAX_CONSECUTIVE_FAILS = 3; // 连续失败阈值，超过则降级

  /**
   * 本地 mock transport：内存三表，供演示 / 测试使用，绝无网络写操作。
   * 真实环境可注入自定义 transport（实现 8 个方法）替换。
   */
  function createMockTransport() {
    var state = { danmaku: [], questions: [], answers: [], seq: 0 };
    function nextId() { return ++state.seq; }
    return {
      _state: state,
      sendDanmaku: function (classroomId, content, clientId) {
        if (!content || !String(content).trim()) return Promise.reject(new Error('empty content'));
        var item = { id: nextId(), classroomId: classroomId, content: String(content), clientId: clientId, createdAt: Date.now() };
        state.danmaku.push(item);
        return Promise.resolve(item);
      },
      fetchDanmaku: function (classroomId, sinceId) {
        return Promise.resolve(state.danmaku.filter(function (d) {
          return d.classroomId === classroomId && d.id > (sinceId || 0);
        }).slice());
      },
      hideDanmaku: function (danmakuId) {
        var item = state.danmaku.find(function (d) { return d.id === danmakuId; });
        if (!item) return Promise.resolve({ ok: false });
        item.hidden = true;
        return Promise.resolve({ ok: true });
      },
      publishQuestion: function (classroomId, question) {
        var q = Object.assign({}, question, { id: nextId(), classroomId: classroomId, createdAt: Date.now() });
        state.questions.push(q);
        return Promise.resolve(q);
      },
      fetchQuestions: function (classroomId, sinceId) {
        return Promise.resolve(state.questions.filter(function (q) {
          return q.classroomId === classroomId && q.id > (sinceId || 0);
        }).slice());
      },
      withdrawQuestion: function (questionId) {
        var q = state.questions.find(function (x) { return x.id === questionId; });
        if (!q) return Promise.resolve({ ok: false });
        q.withdrawn = true;
        return Promise.resolve({ ok: true });
      },
      submitAnswer: function (questionId, studentRef, option) {
        // 唯一约束（questionId + studentRef）防重复作答
        if (state.answers.some(function (a) { return a.questionId === questionId && a.studentRef === studentRef; })) {
          return Promise.reject(new Error('duplicate answer (42501-equivalent)'));
        }
        var ans = { id: nextId(), questionId: questionId, studentRef: studentRef, option: option, createdAt: Date.now() };
        state.answers.push(ans);
        return Promise.resolve(ans);
      },
      fetchAnswers: function (questionId) {
        return Promise.resolve(state.answers.filter(function (a) { return a.questionId === questionId; }).slice());
      }
    };
  }

  /**
   * 创建互动同步器。
   * @param {object} transport 8 方法传输层（默认本地 mock）
   */
  function createSync(transport) {
    transport = transport || createMockTransport();
    var state = {
      lastSeenDanmakuId: 0,   // 已见弹幕最大 id（去重游标）
      consecutiveFails: 0,
      timer: null,            // 单一定时器守卫
      running: false,
      degraded: false,
      classroomId: null,
      onDanmaku: null,        // 回调：收到新弹幕
      onStatus: null          // 回调：状态变化（degraded / recovered）
    };

    function emitStatus(kind) {
      if (typeof state.onStatus === 'function') state.onStatus(kind, state);
    }

    /** 拉一次新弹幕：去重（只取 id > 游标），更新游标。 */
    function pollOnce() {
      if (!state.classroomId) return Promise.resolve([]);
      return transport.fetchDanmaku(state.classroomId, state.lastSeenDanmakuId)
        .then(function (items) {
          state.consecutiveFails = 0;
          if (state.degraded) { state.degraded = false; emitStatus('recovered'); }
          var fresh = (items || []).filter(function (d) {
            return d.id > state.lastSeenDanmakuId;
          });
          fresh.forEach(function (d) {
            if (d.id > state.lastSeenDanmakuId) state.lastSeenDanmakuId = d.id;
            if (!d.hidden && typeof state.onDanmaku === 'function') state.onDanmaku(d);
          });
          return fresh;
        })
        .catch(function (err) {
          state.consecutiveFails += 1;
          if (state.consecutiveFails >= MAX_CONSECUTIVE_FAILS && !state.degraded) {
            state.degraded = true;
            emitStatus('degraded'); // 上层据此显示"连接不稳定，已暂停自动刷新"
            stop();                 // 停止空转
          }
          return [];
        });
    }

    /** 定时器循环：确保同一时刻只有一个 timer 在跑（防叠加）。 */
    function tick() {
      if (!state.running) return;
      pollOnce().then(function () {
        if (state.running && !state.degraded) {
          state.timer = root.setTimeout ? root.setTimeout(tick, POLL_INTERVAL) : setTimeout(tick, POLL_INTERVAL);
        }
      });
    }

    function start(classroomId, handlers) {
      state.classroomId = classroomId;
      if (handlers) {
        state.onDanmaku = handlers.onDanmaku || null;
        state.onStatus = handlers.onStatus || null;
      }
      if (state.running) return; // 幂等：已在运行则不重复启动
      state.running = true;
      state.degraded = false;
      state.consecutiveFails = 0;
      tick();
    }

    function stop() {
      state.running = false;
      if (state.timer) {
        (root.clearTimeout ? root.clearTimeout : clearTimeout)(state.timer);
        state.timer = null;
      }
    }

    /** 窗口重新可见时补拉一次（FR-11）。幂等、不新建定时器。 */
    function refetchOnVisible() {
      if (!state.classroomId) return Promise.resolve([]);
      if (state.degraded) { state.degraded = false; state.consecutiveFails = 0; emitStatus('recovered'); }
      return pollOnce().then(function (fresh) {
        if (state.running && !state.timer) {
          state.timer = (root.setTimeout ? root.setTimeout : setTimeout)(tick, POLL_INTERVAL);
        }
        return fresh;
      });
    }

    return {
      state: state,
      transport: transport,
      start: start,
      stop: stop,
      pollOnce: pollOnce,
      refetchOnVisible: refetchOnVisible,
      sendDanmaku: function (content, clientId) {
        return transport.sendDanmaku(state.classroomId, content, clientId);
      },
      publishQuestion: function (question) { return transport.publishQuestion(state.classroomId, question); },
      fetchQuestions: function (sinceId) { return transport.fetchQuestions(state.classroomId, sinceId); },
      withdrawQuestion: transport.withdrawQuestion,
      hideDanmaku: transport.hideDanmaku,
      submitAnswer: transport.submitAnswer,
      fetchAnswers: transport.fetchAnswers
    };
  }

  return {
    createMockTransport: createMockTransport,
    createSync: createSync,
    POLL_INTERVAL: POLL_INTERVAL,
    MAX_CONSECUTIVE_FAILS: MAX_CONSECUTIVE_FAILS
  };
});
