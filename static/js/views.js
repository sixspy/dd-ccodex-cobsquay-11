/* global Vue */
(function () {
  const { defineComponent } = Vue;

  const LoginView = defineComponent({
    name: "LoginView",
    props: ["api"],
    emits: ["login", "toast"],
    data() {
      return {
        username: "quay01",
        password: "quay01",
        loading: false,
        health: null,
      };
    },
    mounted() {
      this.api.health().then((h) => (this.health = h)).catch(() => {});
    },
    methods: {
      async submit() {
        this.loading = true;
        try {
          const user = await this.api.login(this.username, this.password);
          this.$emit("login", user);
        } catch (e) {
          this.$emit("toast", e.message || "登录失败");
        } finally {
          this.loading = false;
        }
      },
    },
    template: `
    <section class="panel login-panel">
      <h1>码头值班登录</h1>
      <p class="muted">账号 quay01 / quay01 · COBS/SLIP 填充帧遥测</p>
      <form class="form-grid" @submit.prevent="submit">
        <label>值班账号<input v-model="username" autocomplete="username" /></label>
        <label>口令<input v-model="password" type="password" autocomplete="current-password" /></label>
        <button class="primary" :disabled="loading">{{ loading ? '校验中…' : '进入控制台' }}</button>
      </form>
      <p class="footnote" v-if="health">服务状态 {{ health.status }} · 库 {{ health.db }}</p>
    </section>`,
  });

  const FeedView = defineComponent({
    name: "FeedView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        berths: [],
        feeds: [],
        form: { berth_id: 1, hoist_label: "HOIST-01", payload: "QCARGO-吊具姿态|北岸|序列001" },
        lastResult: null,
      };
    },
    async mounted() {
      await this.refresh();
    },
    methods: {
      async refresh() {
        try {
          const b = await this.api.berths();
          this.berths = b.items || [];
          if (this.berths.length && !this.form.berth_id) {
            this.form.berth_id = this.berths[0].id;
          }
          const f = await this.api.feeds();
          this.feeds = f.items || [];
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async submitFeed() {
        try {
          const res = await this.api.feed({
            berth_id: Number(this.form.berth_id),
            hoist_label: this.form.hoist_label,
            payload: this.form.payload,
          });
          this.lastResult = res;
          this.$emit("toast", res.ok ? "投喂成功，已生成 SLIP 帧" : "投喂失败");
          await this.refresh();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    computed: {
      helpHtml() {
        return window.CobsquayHelp ? window.CobsquayHelp.renderHelp("feed") : "";
      },
    },
    template: `
    <section class="split">
      <div class="panel">
        <h2>吊次遥测投喂</h2>
        <p class="muted">明文载荷经 COBS 再 SLIP 封帧，供沙箱试解与正式升册。</p>
        <form class="form-grid" @submit.prevent="submitFeed">
          <label>泊位
            <select v-model="form.berth_id">
              <option v-for="b in berths" :key="b.id" :value="b.id">{{ b.code }} · {{ b.name }}</option>
            </select>
          </label>
          <label>吊具标号<input v-model="form.hoist_label" /></label>
          <label>载荷文本<textarea v-model="form.payload" rows="4"></textarea></label>
          <button class="primary">生成填充帧并入库</button>
        </form>
        <div v-if="lastResult && lastResult.ok" class="result-card">
          <h3>最近帧摘要</h3>
          <p>feed #{{ lastResult.feed_id }} · 长 {{ lastResult.stuffed_len }} 字节</p>
          <pre class="hex">{{ lastResult.stuffed_hex }}</pre>
        </div>
        <div v-html="helpHtml"></div>
      </div>
      <div class="panel table-panel">
        <h3>近期投喂</h3>
        <table>
          <thead><tr><th>ID</th><th>泊位</th><th>吊具</th><th>预览</th><th>时间</th></tr></thead>
          <tbody>
            <tr v-for="row in feeds" :key="row.id">
              <td>{{ row.id }}</td><td>{{ row.berth_code }}</td><td>{{ row.hoist_label }}</td>
              <td class="mono">{{ row.payload_preview }}</td><td>{{ row.created_at }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>`,
  });

  // ---------------------------------------------------------------------------
  // 刀11 · QY-ESC-EDGE-11 断在 ESC 边界复现面板（乙口径：沙箱未齐草稿）
  // ---------------------------------------------------------------------------
  const Cut11Panel = defineComponent({
    name: "Cut11Panel",
    props: ["api"],
    emits: ["toast", "drill-done"],
    data() {
      return {
        report: null,
        drafts: [],
        loading: false,
        loadError: "",
      };
    },
    async mounted() {
      await this.refreshState();
    },
    computed: {
      faceList() {
        const f = (this.report && this.report.faces) || {};
        return [f.half_escape, f.register_fragment, f.first_segment].filter(Boolean);
      },
    },
    methods: {
      pretty(value) {
        try {
          return JSON.stringify(value, null, 1);
        } catch (e) {
          return String(value);
        }
      },
      pillClass(verdict) {
        if (verdict === "green") return "pill ok";
        if (verdict === "red") return "pill bad";
        return "pill warn";
      },
      async refreshState() {
        try {
          const state = await this.api.cut11State();
          this.report = state.latest || null;
          this.drafts = state.drafts || [];
        } catch (e) {
          this.loadError = e.message || "状态加载失败";
        }
      },
      async runDrill() {
        this.loading = true;
        this.loadError = "";
        try {
          const r = await this.api.cutProbe(11, { sample_id: "QY-ESC-EDGE-11" });
          this.report = r;
          await this.refreshState();
          this.$emit("drill-done", r);
          this.$emit(
            "toast",
            r.status === "green"
              ? "刀11 复现通过：三面同源真绿，半截 ESC 未入册"
              : "刀11 演练未通过，见红面详情"
          );
        } catch (e) {
          this.loadError = e.message || "演练请求失败";
          this.$emit("toast", this.loadError);
        } finally {
          this.loading = false;
        }
      },
    },
    template: `
    <section class="panel cut11-panel">
      <div class="cut11-head">
        <div>
          <h2>刀11 · QY-ESC-EDGE-11 断在 ESC 边界</h2>
          <p class="muted">剪刀口落在 ESC(0xDB) 与后继字节缝上：半截转义禁盖章入册。</p>
        </div>
        <div class="cut11-actions">
          <span class="caliber-chip" title="当班选定口径，全程不切换">当班口径锁定 · 乙·沙箱未齐草稿</span>
          <button class="primary" :disabled="loading" @click="runDrill">
            {{ loading ? '复现演练中…' : '运行 QY-ESC-EDGE-11 复现' }}
          </button>
        </div>
      </div>

      <p v-if="loadError" class="error-text">{{ loadError }}</p>

      <template v-if="report">
        <div :class="['verdict-banner', report.status === 'green' ? 'is-green' : 'is-red']">
          <span class="verdict-mark">{{ report.status === 'green' ? '● 真绿 PASS' : '● 假绿/失败 RED' }}</span>
          <span class="verdict-sub" v-if="report.timing && report.replay">
            run #{{ report.run_id }} · 净增正式吊次 {{ report.formal_delta }}/{{ report.expected_formal_delta }} ·
            演练 {{ report.timing.drill_elapsed_ms }}ms · 重放 {{ report.replay.elapsed_ms }}ms / 预算 {{ report.replay.budget_ms }}ms
          </span>
          <span class="verdict-sub" v-else>run #{{ report.run_id }} · {{ report.error || '演练未产出完整报告' }}</span>
        </div>

        <div class="cut11-sample" v-if="report.sample">
          <p><b>样本帧</b>（{{ report.sample.frame_len }} 字节，ESC@{{ report.sample.esc_offset }}，切口 cut@{{ report.sample.cut_at }}，后继 {{ report.sample.follow_hex }}）</p>
          <pre class="hex small">{{ report.sample.frame_hex }}</pre>
          <p class="muted small">前半（止于 ESC）：<span class="mono">{{ report.sample.chunk_a_hex }}</span></p>
          <p class="muted small">后半（始于后继字节）：<span class="mono">{{ report.sample.chunk_b_hex }}</span></p>
        </div>

        <div class="face-grid" v-if="faceList.length === 3">
          <div v-for="face in faceList" :key="face.name" class="face-card" :class="face.verdict">
            <div class="face-head">
              <h4>{{ face.name }}</h4>
              <span :class="pillClass(face.verdict)">{{ face.verdict === 'green' ? '同源绿' : '红' }}</span>
            </div>
            <p class="face-summary">{{ face.summary }}</p>
            <p class="muted small">源 run #{{ face.source_run_id }} · 正式条目 #{{ face.source_entry_id }}</p>
          </div>
        </div>

        <div class="cut11-block" v-if="report.stages">
          <h4>复现阶段时间线（盖章前册面行数 = {{ report.baseline.formal_total }}）</h4>
          <ol class="stage-list">
            <li v-for="st in report.stages" :key="st.stage">
              <details>
                <summary><span class="stage-name">{{ st.stage }}</span></summary>
                <pre class="json">{{ pretty(st) }}</pre>
              </details>
            </li>
          </ol>
        </div>

        <div class="cut11-grid-2" v-if="report.contention && report.replay">
          <div class="cut11-block">
            <h4>争用：两路半截 ESC 交错</h4>
            <ul class="order-list">
              <li v-for="(o, i) in report.contention.interleave_order" :key="i">{{ o }}</li>
            </ul>
            <table class="mini-table">
              <thead><tr><th>路</th><th>feed</th><th>正式条目</th><th>序号</th><th>结果</th></tr></thead>
              <tbody>
                <tr v-for="c in report.contention.commits" :key="c.tag">
                  <td>{{ c.tag }}</td><td>{{ c.feed_id }}</td><td>{{ c.entry_id }}</td>
                  <td>{{ c.sequence_no }}</td>
                  <td><span :class="c.ok ? 'pill ok' : 'pill bad'">{{ c.ok ? '一次入册' : (c.error || '失败') }}</span></td>
                </tr>
              </tbody>
            </table>
            <p class="small">
              双宣布：<span :class="report.contention.double_announce ? 'pill bad' : 'pill ok'">{{ report.contention.double_announce ? '是' : '否' }}</span>
              串扰：<span :class="report.contention.cross_contamination ? 'pill bad' : 'pill ok'">{{ report.contention.cross_contamination ? '是' : '否' }}</span>
            </p>
          </div>

          <div class="cut11-block">
            <h4>多刀等价重放 + 耗时预算</h4>
            <ul class="kv-list">
              <li><span>切口总数</span><b>{{ report.replay.cut_positions }}</b></li>
              <li><span>全部切口成帧</span><b>{{ report.replay.all_cuts_complete ? '是' : '否' }}</b></li>
              <li><span>解出载荷种类</span><b>{{ report.replay.distinct_payloads }}</b></li>
              <li><span>各刀正式吊次一致</span><b>{{ report.replay.payloads_identical ? '是' : '否' }}</b></li>
              <li><span>重放耗时</span><b>{{ report.replay.elapsed_ms }} ms</b></li>
              <li><span>预算</span><b>{{ report.replay.budget_ms }} ms</b></li>
              <li><span>留在预算内</span>
                <b><span :class="report.replay.within_budget ? 'pill ok' : 'pill bad'">{{ report.replay.within_budget ? '是' : '否' }}</span></b>
              </li>
            </ul>
            <h4>失败现象终态核查</h4>
            <ul class="check-list">
              <li><span :class="report.failure_signals_absent.phenomenon_A_half_esc_in_formal ? 'pill bad' : 'pill ok'">
                {{ report.failure_signals_absent.phenomenon_A_half_esc_in_formal ? '存在' : '未发生' }}</span>
                甲：半截 ESC 写进正式吊次册</li>
              <li><span :class="report.failure_signals_absent.phenomenon_B_draft_as_first_complete ? 'pill bad' : 'pill ok'">
                {{ report.failure_signals_absent.phenomenon_B_draft_as_first_complete ? '存在' : '未发生' }}</span>
                乙：稳定板把未齐草稿算首段完成</li>
              <li><span :class="report.failure_signals_absent.contention_double_announce ? 'pill bad' : 'pill ok'">
                {{ report.failure_signals_absent.contention_double_announce ? '存在' : '未发生' }}</span>
                争用：两路交错都宣布入册</li>
            </ul>
            <p class="muted small">同源一致：{{ report.same_source.consistent ? '三面共享同一 run / formal_commit 源' : '不一致，视为未完成' }}</p>
          </div>
        </div>

        <div class="cut11-block" v-if="report.checks">
          <h4>全部检查项（{{ report.checks.filter(c => c.ok).length }}/{{ report.checks.length }} 通过）</h4>
          <ul class="check-list compact">
            <li v-for="c in report.checks" :key="c.check">
              <span :class="c.ok ? 'pill ok' : 'pill bad'">{{ c.ok ? 'PASS' : 'FAIL' }}</span>
              <span class="check-name">{{ c.check }}</span>
              <span class="muted small">{{ c.detail }}</span>
            </li>
          </ul>
        </div>
      </template>

      <div class="cut11-block">
        <h4>填充帧沙箱 · 未齐草稿台账</h4>
        <table class="mini-table draft-table">
          <thead><tr><th>ID</th><th>流</th><th>状态</th><th>ESC偏移</th><th>已收字节(hex)</th><th>正式条目</th></tr></thead>
          <tbody>
            <tr v-for="d in drafts" :key="d.id">
              <td>{{ d.id }}</td>
              <td class="mono small">{{ d.stream_id }}</td>
              <td><span :class="['pill', d.state === 'committed' ? 'ok' : (d.state === 'rejected' ? 'bad' : 'warn')]">{{ d.state }}</span></td>
              <td>{{ d.pending_esc_offset ?? '—' }}</td>
              <td class="mono small hex-cell">{{ d.received_hex }}</td>
              <td>{{ d.commit_entry_id ?? '—' }}</td>
            </tr>
            <tr v-if="!drafts.length"><td colspan="6" class="muted">尚无草稿；运行复现后在此留痕。</td></tr>
          </tbody>
        </table>
      </div>
    </section>`,
  });

  const SandboxView = defineComponent({
    name: "SandboxView",
    components: { Cut11Panel },
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        feeds: [],
        frameHex: "",
        feedId: null,
        result: null,
        cuts: [],
      };
    },
    async mounted() {
      try {
        const f = await this.api.feeds();
        this.feeds = f.items || [];
        if (this.feeds[0]) {
          this.feedId = this.feeds[0].id;
          this.frameHex = this.feeds[0].stuffed_hex;
        }
        const c = await this.api.cuts();
        this.cuts = c.items || [];
      } catch (e) {
        this.$emit("toast", e.message);
      }
    },
    methods: {
      pickFeed(id) {
        const row = this.feeds.find((x) => x.id === id);
        if (row) this.frameHex = row.stuffed_hex;
      },
      async runDecode() {
        try {
          this.result = await this.api.sandbox({ frame_hex: this.frameHex, feed_id: this.feedId });
          this.$emit("toast", this.result.decode_ok ? "沙箱试解通过" : "试解失败，见详情");
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async probeCut(id) {
        try {
          const r = await this.api.cutProbe(id, { frame_hex: this.frameHex });
          this.$emit("toast", "刀" + id + " → " + r.status);
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      runCut11() {
        if (this.$refs.cut11Panel) {
          this.$refs.cut11Panel.runDrill();
        }
      },
      forwardToast(msg) {
        this.$emit("toast", msg);
      },
    },
    template: `
    <div class="sandbox-page">
    <section class="panel">
      <h2>填充帧沙箱</h2>
      <p class="muted">在此试解 SLIP+COBS，不写正式吊次册；刀11 已落地 ESC 边界复现，其余十四刀仍为 pending 预埋。</p>
      <div class="sandbox-grid">
        <label>关联投喂
          <select v-model="feedId" @change="pickFeed(Number(feedId))">
            <option v-for="f in feeds" :key="f.id" :value="f.id">#{{ f.id }} {{ f.hoist_label }}</option>
          </select>
        </label>
        <label>帧十六进制<textarea v-model="frameHex" rows="6" class="mono"></textarea></label>
        <button class="primary" @click="runDecode">试解帧</button>
      </div>
      <div v-if="result" class="result-card" :class="{ ok: result.decode_ok, bad: !result.decode_ok }">
        <h3>试解结果</h3>
        <p>通过：{{ result.decode_ok ? '是' : '否' }}</p>
        <p v-if="result.slip_error">SLIP：{{ result.slip_error }}</p>
        <p v-if="result.cobs_error">COBS：{{ result.cobs_error }}</p>
        <p v-if="result.roundtrip">往返载荷 {{ result.roundtrip.payload_hex }}</p>
      </div>
      <div class="cuts-grid">
        <button v-for="c in cuts" :key="c.cut_id"
                :class="['ghost', { 'cut-live': c.cut_id === 11 }]"
                @click="c.cut_id === 11 ? runCut11() : probeCut(c.cut_id)">
          刀{{ c.cut_id }} {{ c.title }}<span v-if="c.cut_id === 11" class="cut-live-tag">已落地</span>
        </button>
      </div>
    </section>
    <Cut11Panel ref="cut11Panel" :api="api" @toast="forwardToast" />
    </div>`,
  });

  const FormalView = defineComponent({
    name: "FormalView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return { items: [], feedId: "", versionId: 1 };
    },
    async mounted() {
      await this.load();
    },
    methods: {
      async load() {
        try {
          const res = await this.api.formalList();
          this.items = res.items || [];
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async commit() {
        try {
          const res = await this.api.formalCommit({
            feed_id: Number(this.feedId),
            frame_version_id: Number(this.versionId),
          });
          this.$emit("toast", res.ok ? "已写入正式册 序" + res.sequence_no : res.error || "失败");
          await this.load();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>正式吊次册</h2>
      <p class="muted">仅 decode 通过且版本已登记之投喂可升册；刀11 复现到齐后的一次写入亦在此留档（QY-ESC-EDGE-11）。</p>
      <div class="inline-form">
        <label>投喂 ID<input v-model="feedId" /></label>
        <label>帧版本<input v-model="versionId" type="number" min="1" /></label>
        <button class="primary" @click="commit">确认升册</button>
        <button class="ghost" @click="load">刷新</button>
      </div>
      <table>
        <thead><tr><th>序</th><th>泊位</th><th>吊具</th><th>版本</th><th>载荷</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="row.id" :class="{ 'cut11-row': String(row.hoist_label).indexOf('QY-ESC-EDGE-11') === 0 }">
            <td>{{ row.sequence_no }}</td>
            <td>{{ row.berth_code }}</td>
            <td>{{ row.hoist_label }}</td>
            <td>{{ row.version_label }}</td>
            <td class="mono">{{ row.payload_hex }}</td>
            <td>{{ row.committed_at }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  const RefuseView = defineComponent({
    name: "RefuseView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return { items: [], summary: {}, probeHex: "c0c0" };
    },
    async mounted() {
      await this.reload();
    },
    methods: {
      async reload() {
        try {
          const res = await this.api.refuseList();
          this.items = res.items || [];
          this.summary = res.summary || {};
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async probe() {
        try {
          await this.api.refuseProbe({ frame_hex: this.probeHex, source: "ui" });
          this.$emit("toast", "已探测帧");
          await this.reload();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>拒帧廊</h2>
      <p class="muted">展示被拒帧与原因，禁止与正式册混读假绿；刀11 止于 ESC 缝的半截转义以 esc_truncated 登记于此。</p>
      <p>累计 {{ summary.total || 0 }} 条</p>
      <div class="inline-form">
        <input v-model="probeHex" class="mono wide" />
        <button @click="probe">探测并登记</button>
      </div>
      <table>
        <thead><tr><th>来源</th><th>原因</th><th>说明</th><th>帧</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="row.id">
            <td class="small">{{ row.source }}</td>
            <td><span class="pill bad">{{ row.display_status }}</span>
                <span class="reason-code mono small">{{ row.reason_code }}</span></td>
            <td>{{ row.reason_text }}</td>
            <td class="mono small">{{ row.frame_hex }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  const LinePerfView = defineComponent({
    name: "LinePerfView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        board: { samples: [], aggregate: {}, segment_gate: { segments: [], rule: "" } },
        form: { berth_id: 1, bps: 110000, budget_bps: 128000 },
        berths: [],
      };
    },
    async mounted() {
      try {
        const b = await this.api.berths();
        this.berths = b.items || [];
      } catch (e) {
        /* ignore */
      }
      await this.refresh();
    },
    methods: {
      async refresh() {
        try {
          this.board = await this.api.lineBoard();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async sample() {
        try {
          await this.api.lineSample({
            berth_id: Number(this.form.berth_id),
            bps: Number(this.form.bps),
            budget_bps: Number(this.form.budget_bps),
          });
          this.$emit("toast", "已记录线速采样");
          await this.refresh();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>线速稳定板</h2>
      <p class="muted">对比预算线速与实测，越阈不得标齐套绿；首段完成只认同源正式提交，不认同沙箱半截草稿（刀11）。</p>
      <div class="stats">
        <div class="stat">均值 {{ Number(board.aggregate.avg_bps || 0).toFixed(0) }} bps</div>
        <div class="stat">峰值 {{ Number(board.aggregate.peak_bps || 0).toFixed(0) }} bps</div>
        <div class="stat">越阈次数 {{ board.aggregate.over_count || 0 }}</div>
      </div>

      <div class="cut11-block gate-block" v-if="board.segment_gate && board.segment_gate.segments && board.segment_gate.segments.length">
        <h4>首段完成闸门（刀11 同源）</h4>
        <p class="muted small">{{ board.segment_gate.rule }}</p>
        <table class="mini-table">
          <thead><tr><th>吊段</th><th>阶段</th><th>首段完成</th><th>事实源</th><th>来源引用</th><th>时间</th></tr></thead>
          <tbody>
            <tr v-for="s in board.segment_gate.segments" :key="s.id">
              <td class="mono small">{{ s.segment_key }}</td>
              <td>{{ s.phase }}</td>
              <td><span :class="s.counted_as_first_complete ? 'pill ok' : 'pill warn'">{{ s.gate_label }}</span></td>
              <td class="small">{{ s.source_kind }}</td>
              <td class="mono small">{{ s.source_ref || '—' }}</td>
              <td class="small">{{ s.created_at }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="inline-form">
        <select v-model="form.berth_id">
          <option v-for="b in berths" :key="b.id" :value="b.id">{{ b.code }}</option>
        </select>
        <input v-model="form.bps" type="number" placeholder="实测 bps" />
        <input v-model="form.budget_bps" type="number" placeholder="预算 bps" />
        <button class="primary" @click="sample">录入采样</button>
      </div>
      <table>
        <thead><tr><th>泊位</th><th>实测</th><th>预算</th><th>稳定</th><th>齐套</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="s in board.samples" :key="s.id">
            <td>{{ s.berth_code }}</td>
            <td>{{ s.bps }}</td>
            <td>{{ s.budget_bps }}</td>
            <td>{{ s.stable_label }}</td>
            <td><span :class="['pill', s.kit_green && s.stable ? 'ok' : 'warn']">{{ s.kit_label }}</span></td>
            <td>{{ s.sampled_at }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  window.CobsquayViews = {
    LoginView,
    FeedView,
    SandboxView,
    Cut11Panel,
    FormalView,
    RefuseView,
    LinePerfView,
  };
})();
