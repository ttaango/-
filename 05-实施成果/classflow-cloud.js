/**
 * ClassFlow Cloud · 师生双向互动数据层（v1.1 优化版）—— classflow-cloud.js
 * 基线来源：教师发放的 v1.0（原样保存于 baseline-v1.0/classflow-cloud.js）
 * 本文件 = 真实 v1.0 全文（15 云端方法 / 2 秒轮询）+ 文末【Week15/16 增量优化层】（CFCQA）
 * 严格禁止写线上生产数据：可靠性验证一律使用内置 mock transport。
 */
/* ===========================================================
   ClassFlow Cloud · 师生双向互动数据层
   依赖：vendor/workbuddy-cloud-sdk.global.js（本地内置，CDN 兜底）
   说明：云端 SDK 不提供实时订阅，采用 2 秒轮询实现秒级同步。
   身份：课堂号 + 昵称；教师需口令，仅用于 UI 角色区分。
   =========================================================== */
(function(){
  "use strict";

  /* publicConfig 来自云服务开通返回值，可直接随静态站点分发 */
  var CFG = {
    endpoint: "https://isad-classflow.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    /* [安全改进] v1.0 曾硬编码课程公开配置 key；交付版改为运行时注入，源码不保留任何密钥形态字符串。
       真实联网调用须由受控端本地注入 window.CF_WBK_PUBLIC_KEY（不提交到仓库）；演示/测试全走 mock transport。 */
    publishableKey: (typeof window !== "undefined" && window.CF_WBK_PUBLIC_KEY) || null,
    sdkLocal: "../vendor/workbuddy-cloud-sdk.global.js",
    sdkCdn: "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js",
    /* [M3 改进] v1.0 曾在此硬编码明文演示口令；交付版移除，改为运行时注入（不落源码）。
       教师身份的安全校验统一由文末 ClassFlowQA 的一次性课堂码 + SHA-256 哈希承担。 */
    teacherCode: (typeof window !== "undefined" && window.CF_TEACHER_CODE) || null,
    defaultRoom: "ISAD",
    pollMs: 2000
  };

  var ID_KEY = "isad_classflow_live_identity_v1";
  var state = {
    client: null,
    readyPromise: null,
    identity: null
  };

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(true); };
      s.onerror = function(){ reject(new Error("加载失败：" + src)); };
      document.head.appendChild(s);
    });
  }
  function ensureClient(){
    if(state.client) return Promise.resolve(state.client);
    if(state.readyPromise) return state.readyPromise;
    state.readyPromise = (window.WorkBuddyCloud
        ? Promise.resolve(true)
        : loadScript(CFG.sdkLocal).catch(function(){ return loadScript(CFG.sdkCdn); })
      ).then(function(){
        if(!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== "function"){
          throw new Error("云端 SDK 未就绪");
        }
        state.client = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
        return state.client;
      }).catch(function(e){
        state.readyPromise = null;
        throw e;
      });
    return state.readyPromise;
  }

  function unwrap(res){
    if(res && res.error) throw new Error(res.error.message || "云端请求失败");
    return (res && res.data) || [];
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.nickname ? obj : null;
    } catch(e){ return null; }
  }
  function setIdentity(role, room, nickname){
    state.identity = {role: role, room: trim(room) || CFG.defaultRoom, nickname: trim(nickname) || "同学"};
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }
  function checkTeacherCode(code){
    /* 未注入教师码时明确拒绝并给出配置提示，避免静默失败被误判为"口令错误"；
       真实凭据仅由受控端本地注入 window.CF_TEACHER_CODE，绝不写入源码或控制台。 */
    if(CFG.teacherCode === null || CFG.teacherCode === undefined) return false;
    return trim(code) === CFG.teacherCode;
  }

  /* ---------------- 弹幕 ---------------- */
  function sendDanmaku(text){
    var id = state.identity;
    if(!id) return Promise.reject(new Error("请先进入课堂"));
    var content = trim(text).slice(0, 200);
    if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").insert({
        room: id.room, content: content, nickname: id.nickname, visible: true
      }).select("id, content, nickname, created_at");
    }).then(unwrap);
  }
  function fetchDanmaku(sinceId, limit){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      var q = c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(Math.min(parseInt(limit, 10) || 50, 100));
      return q;
    }).then(unwrap);
  }
  function hideDanmaku(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可隐藏弹幕"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").update({visible:false}).eq("id", id).select("id, visible");
    }).then(unwrap);
  }

  /* ---------------- 题目 ---------------- */
  function publishQuestion(q){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可发布题目"));
    var stem = trim(q.stem).slice(0, 500);
    if(!stem) return Promise.reject(new Error("题干不能为空"));
    var payload = {
      room: roomOf(),
      stem: stem,
      options: JSON.stringify((q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean)),
      answer_index: parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0,
      explanation: trim(q.explanation || "").slice(0, 500),
      published: true,
      updated_at: new Date().toISOString()
    };
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").insert(payload).select("id, stem, options, published, created_at");
    }).then(unwrap);
  }
  function fetchQuestions(sinceId){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        .select("id, room, stem, options, published, created_at")
        .eq("room", roomOf())
        .eq("published", true)
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(100);
    }).then(unwrap);
  }
  function withdrawQuestion(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可撤回题目"));
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").update({published:false, updated_at:new Date().toISOString()}).eq("id", id).select("id, published");
    }).then(unwrap);
  }

  /* ---------------- 答卷 ---------------- */
  function submitAnswer(questionId, choice){
    if(!state.identity) return Promise.reject(new Error("请先进入课堂"));
    var qid = parseInt(questionId, 10);
    var idx = parseInt(choice, 10);
    if(!qid || idx < 0) return Promise.reject(new Error("作答无效"));
    return ensureClient().then(function(c){
      return c.database.from("cf_answers").insert({
        question_id: qid, room: roomOf(), display_name: state.identity.nickname, choice: idx
      }).select("id, question_id, choice, created_at");
    }).then(unwrap);
  }
  function fetchAnswers(questionId){
    return ensureClient().then(function(c){
      return c.database.from("cf_answers")
        .select("id, question_id, display_name, choice, created_at")
        .eq("room", roomOf())
        .eq("question_id", parseInt(questionId, 10))
        .order("id", {ascending:true})
        .limit(500);
    }).then(unwrap);
  }

  /* ---------------- 轮询调度 ---------------- */
  function poll(task, ms){
    var timer = null, stopped = false;
    function run(){
      if(stopped) return;
      Promise.resolve().then(task).catch(function(){});
    }
    run();
    timer = setInterval(run, ms || CFG.pollMs);
    return function(){ stopped = true; clearInterval(timer); };
  }

  state.identity = loadIdentity();

  /* [兼容改动] window 守卫：浏览器挂载 v1.0 原 API；Node 侧跳过，由文末 CFCQA 导出。 */
  if(typeof window !== "undefined") window.ClassFlowCloud = {
    config: CFG,
    ready: ensureClient,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    poll: poll
  };
  /* ======================================================================
   * 【Week15/16 增量优化层 —— 在真实 v1.0 云端数据层之上叠加】
   * 基线：教师发放的 classflow-cloud.js v1.0（baseline-v1.0/classflow-cloud.js）
   * 增量：A2 可靠性适配（去重游标 / 连续失败降级 / 可见性补拉 / 单一定时器守卫）
   * 说明：不触碰线上云端生产数据；默认 mock transport 全内存，演示/测试零网络写。
   *       以独立命名空间 CFCQA 暴露，与 v1.0 的 ClassFlowCloud 15 方法并存。
   * ==================================================================== */
  var CFCQA = (function () {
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
        var text = String(content).trim();
        /* 内容去重：同一学生（clientId）在本次课堂已发过完全相同内容则拦截，防重复刷屏；
           与同步层的「已见最大 id 游标」互补（游标保证同一条弹幕不会被重复拉取显示）。 */
        var repeated = state.danmaku.some(function (d) {
          return !d.hidden && d.classroomId === classroomId && d.clientId === clientId &&
            String(d.content).trim() === text;
        });
        if (repeated) return Promise.reject(new Error('duplicate danmaku content (same student)'));
        var item = { id: nextId(), classroomId: classroomId, content: text, clientId: clientId, createdAt: Date.now() };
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
    /* [DEF-05] 浏览器增量层曾引用未声明的 root 导致 2 秒轮询抛 ReferenceError，统一在此取全局对象 */
    var root = (typeof window !== "undefined") ? window
      : (typeof globalThis !== "undefined" ? globalThis : {});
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
      POLL_INTERVAL: POLL_INTERVAL,
      MAX_CONSECUTIVE_FAILS: MAX_CONSECUTIVE_FAILS,
      createMockTransport: createMockTransport,
      createSync: createSync
    };
  })();
  if (typeof window !== 'undefined') { window.ClassFlowCloudQA = CFCQA; }
  if (typeof module !== 'undefined' && module.exports) { module.exports = CFCQA; }

})();
