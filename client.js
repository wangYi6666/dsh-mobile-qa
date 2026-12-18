window.__ModuleLoader__.load({
  id: 'dsh-plugin-ai-phone-qa',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const inject = ['slots'];
    const VERSION = '0.9.0';

    const colors = {
      text: 'var(--dsw-alias-label-primary, #1f2328)',
      muted: 'var(--dsw-alias-label-secondary, #59636e)',
      border: 'var(--dsw-alias-border-secondary, rgba(127, 127, 127, 0.25))',
      surface: 'var(--dsw-alias-bg-layer-1, rgba(127, 127, 127, 0.06))',
    };

    function section() {
      const item = (title, body) => React.createElement(
        'div',
        { style: { border: `1px solid ${colors.border}`, borderRadius: '12px', padding: '12px 14px', background: colors.surface } },
        React.createElement('div', { style: { fontWeight: 600, marginBottom: '4px', color: colors.text } }, title),
        React.createElement('div', { style: { color: colors.muted, fontSize: '13px', lineHeight: 1.6 } }, body),
      );
      return React.createElement(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '4px 0 12px' } },
        React.createElement('div', { style: { color: colors.muted, fontSize: '13px' } }, `AI 真机测试插件 v${VERSION}`),
        React.createElement(TaskCenter),
        item('1. 连接 Android 真机', '在对话中让助手运行 phone_health、phone_list_devices 和 phone_connect。手机需开启开发者选项与无线调试，并使用授权测试设备。'),
        item('2. 录制或编写 YAML 用例', '使用 phone_case_draft_start / phone_case_draft_finish 将探索操作录制为 YAML，或直接编辑 cases 目录下的用例。phone_run_case 可执行单条用例。'),
        item('3. 生成客户交付包', '运行 phone_generate_deliverables 生成测试计划、用例、执行记录、缺陷清单、测试总结、需求追踪矩阵、自动化脚本；存在性能样本或覆盖率快照时还会附带对应报告。'),
        item('4. 缺陷与需求', 'phone_create_defect_from_run 可从失败运行生成缺陷；phone_import_requirements 支持 YAML/JSON/Markdown/文本/DOCX/PDF 需求文件。'),
        item('5. 无线调试配对', '在手机开发者选项中打开无线调试，选择“使用配对码配对”。在任务中心输入配对地址和 6 位配对码并点击配对；配对成功后输入无线调试连接端口并点击连接。配对码只在本机浏览器与 Host 之间提交，不进入聊天记录。'),
        item('6. 配置与限制', '插件配置提供 adbPath、dataDir、casesDir、deliverablesDir、requirementsDir、commandTimeoutMs 等字段。任务中心读取 SQLite、本地目录和 ADB 设备列表；当前支持配对和连接按钮。断开、启动/停止任务和实时日志流尚未实现。'),
        React.createElement('div', { style: { color: colors.muted, fontSize: '12px', lineHeight: 1.6 } },
          '运行日志、用例、SQLite 数据和交付包位于 dataDir 下。插件不会自动越权操作未授权设备。'),
      );
    }

    function formatTime(value) {
      if (!value) return '-';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
    }

    function TaskCenter() {
      const [data, setData] = React.useState(null);
      const [error, setError] = React.useState('');
      const [loading, setLoading] = React.useState(true);
      const [reload, setReload] = React.useState(0);

      React.useEffect(() => {
        let alive = true;
        setLoading(true);
        const endpoint = new URL('/ai-phone-qa/summary', document.baseURI).toString();
        fetch(endpoint, { credentials: 'same-origin', headers: { accept: 'application/json' } })
          .then(async (response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
          })
          .then((payload) => {
            if (!alive) return;
            setData(payload);
            setError('');
          })
          .catch((reason) => {
            if (alive) setError(String(reason && reason.message ? reason.message : reason));
          })
          .finally(() => {
            if (alive) setLoading(false);
          });
        return () => { alive = false; };
      }, [reload]);

      const stat = (label, value) => React.createElement(
        'div',
        { key: label, style: { border: `1px solid ${colors.border}`, borderRadius: '10px', padding: '8px 10px', minWidth: '86px', background: colors.surface } },
        React.createElement('div', { style: { fontSize: '20px', fontWeight: 600, color: colors.text } }, value),
        React.createElement('div', { style: { fontSize: '12px', color: colors.muted } }, label),
      );
      const row = (label, value) => React.createElement(
        'div',
        { key: label, style: { display: 'flex', justifyContent: 'space-between', gap: '10px', borderBottom: `1px solid ${colors.border}`, padding: '6px 0', fontSize: '13px' } },
        React.createElement('span', { style: { color: colors.muted } }, label),
        React.createElement('span', { style: { color: colors.text, textAlign: 'right' } }, value),
      );

      const counts = data && data.counts ? data.counts : {};
      const children = [
        React.createElement('div', { key: 'header', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' } },
          React.createElement('div', { style: { fontWeight: 600, color: colors.text } }, '任务中心'),
          React.createElement('button', {
            type: 'button',
            onClick: () => setReload((value) => value + 1),
            style: { cursor: 'pointer', border: `1px solid ${colors.border}`, borderRadius: '8px', padding: '4px 10px', background: 'transparent', color: colors.text },
          }, loading ? '刷新中' : '刷新')),
        React.createElement('div', { key: 'stats', style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
          stat('用例文件', counts.cases ?? '-'),
          stat('运行', counts.runs ?? '-'),
          stat('缺陷', counts.defects ?? '-'),
          stat('需求', counts.requirements ?? '-'),
          stat('性能样本', counts.performanceSamples ?? '-'),
          stat('覆盖率快照', counts.coverageSnapshots ?? '-'),
          stat('白盒运行', counts.projectTestRuns ?? '-')),
        error
          ? React.createElement('div', { key: 'error', style: { color: 'var(--dsw-alias-label-danger, #b42318)', fontSize: '13px' } },
            `任务中心数据加载失败：${error}`)
          : null,
        data
          ? React.createElement('div', { key: 'details', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' } },
            React.createElement('div', { style: { border: `1px solid ${colors.border}`, borderRadius: '10px', padding: '10px 12px' } },
              React.createElement('div', { style: { fontWeight: 600, marginBottom: '4px', color: colors.text } }, '最近运行'),
              ...(data.recentRuns || []).slice(0, 5).map((run) => row(
                `${run.caseId} · ${run.status}`,
                `${formatTime(run.startedAt)} · 步骤 ${run.passedSteps}/${run.totalSteps}`,
              ))),
            React.createElement('div', { style: { border: `1px solid ${colors.border}`, borderRadius: '10px', padding: '10px 12px' } },
              React.createElement('div', { style: { fontWeight: 600, marginBottom: '4px', color: colors.text } }, '最近缺陷'),
              ...(data.recentDefects || []).slice(0, 5).map((defect) => row(
                `${defect.id} · ${defect.status}`,
                defect.title,
              ))),
            React.createElement('div', { style: { border: `1px solid ${colors.border}`, borderRadius: '10px', padding: '10px 12px' } },
              React.createElement('div', { style: { fontWeight: 600, marginBottom: '4px', color: colors.text } }, '最近交付包'),
              ...(data.latestDeliverables || []).slice(0, 5).map((deliverable) => row(
                deliverable.name,
                formatTime(deliverable.modifiedAt),
              )),
              (data.latestDeliverables || []).length === 0
                ? React.createElement('div', { style: { color: colors.muted, fontSize: '13px' } }, '尚无交付包')
                : null),
            React.createElement('div', { style: { border: `1px solid ${colors.border}`, borderRadius: '10px', padding: '10px 12px' } },
              React.createElement('div', { style: { fontWeight: 600, marginBottom: '4px', color: colors.text } }, 'ADB 设备'),
              ...(data.devices || []).slice(0, 5).map((device) => row(
                device.serial,
                `${device.state} · ${device.connection}${device.model ? ` · ${device.model}` : ''}`,
              )),
              (data.devices || []).length === 0
                ? React.createElement('div', { style: { color: colors.muted, fontSize: '13px' } }, '无已连接设备')
                : null),
            React.createElement('div', { style: { border: `1px solid ${colors.border}`, borderRadius: '10px', padding: '10px 12px' } },
              React.createElement('div', { style: { fontWeight: 600, marginBottom: '4px', color: colors.text } }, 'mDNS 发现'),
              ...(data.discoveredServices || []).slice(0, 5).map((service) => row(
                service.address,
                `${service.name} · ${service.service}`,
              )),
              (data.discoveredServices || []).length === 0
                ? React.createElement('div', { style: { color: colors.muted, fontSize: '13px' } }, '未发现无线调试服务')
                : null))
          : React.createElement('div', { key: 'loading', style: { color: colors.muted, fontSize: '13px' } }, loading ? '正在加载任务中心…' : '暂无数据'),
        data
          ? React.createElement(DeviceActions, {
            key: 'device-actions',
            onRefresh: () => setReload((value) => value + 1),
          })
          : null,
      ];
      return React.createElement(
        'div',
        { style: { border: `1px solid ${colors.border}`, borderRadius: '12px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px', background: colors.surface } },
        ...children.filter(Boolean),
      );
    }

    function DeviceActions({ onRefresh }) {
      const [pairAddress, setPairAddress] = React.useState('');
      const [pairCode, setPairCode] = React.useState('');
      const [connectAddress, setConnectAddress] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [error, setError] = React.useState('');

      const send = (action) => {
        setBusy(true);
        setMessage('');
        setError('');
        fetch(new URL('/ai-phone-qa/device-action', document.baseURI).toString(), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(action),
        })
          .then(async (response) => {
            const payload = await response.json();
            if (!response.ok || !payload.ok) {
              throw new Error(payload && payload.error && payload.error.message ? payload.error.message : `HTTP ${response.status}`);
            }
            return payload;
          })
          .then((payload) => {
            setMessage(payload.message || `${payload.type} 操作成功`);
            if (payload.type === 'pair') setPairCode('');
            if (onRefresh) onRefresh();
          })
          .catch((reason) => {
            setError(String(reason && reason.message ? reason.message : reason));
          })
          .finally(() => setBusy(false));
      };

      const inputStyle = {
        boxSizing: 'border-box',
        width: '100%',
        border: `1px solid ${colors.border}`,
        borderRadius: '8px',
        padding: '6px 8px',
        background: 'transparent',
        color: colors.text,
        font: 'inherit',
      };
      const field = (label, value, setter, type, placeholder) => React.createElement(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: colors.muted, flex: '1 1 150px', minWidth: '120px' } },
        label,
        React.createElement('input', {
          type,
          value,
          placeholder,
          autoComplete: 'off',
          onChange: (event) => setter(event.target.value),
          style: inputStyle,
        }),
      );
      const button = (label, handler) => React.createElement('button', {
        type: 'button',
        disabled: busy,
        onClick: handler,
        style: {
          cursor: busy ? 'default' : 'pointer',
          border: `1px solid ${colors.border}`,
          borderRadius: '8px',
          padding: '6px 12px',
          background: 'transparent',
          color: colors.text,
          opacity: busy ? 0.5 : 1,
        },
      }, label);

      return React.createElement(
        'div',
        { style: { border: `1px solid ${colors.border}`, borderRadius: '12px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px', background: colors.surface } },
        React.createElement('div', { style: { fontWeight: 600, color: colors.text } }, '无线调试配对与连接'),
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'flex-end' } },
          field('配对地址（host:port）', pairAddress, setPairAddress, 'text', '192.168.1.20:37123'),
          field('六位配对码（仅本地提交，不进入聊天）', pairCode, setPairCode, 'password', '123456'),
          button('配对', () => {
            const address = pairAddress.trim();
            const code = pairCode.trim();
            if (!address || !/^\d{6}$/.test(code)) {
              setError('请输入 host:port 格式的配对地址和 6 位配对码。');
              return;
            }
            send({ type: 'pair', address, code });
          })),
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'flex-end' } },
          field('连接地址（无线调试连接端口）', connectAddress, setConnectAddress, 'text', '192.168.1.20:5555'),
          button('连接', () => {
            const address = connectAddress.trim();
            if (!address) {
              setError('请输入无线调试详情页显示的 IP:端口。');
              return;
            }
            send({ type: 'connect', address });
          })),
        message
          ? React.createElement('div', { style: { color: 'var(--dsw-alias-label-success, #18794e)', fontSize: '13px' } }, message)
          : null,
        error
          ? React.createElement('div', { style: { color: 'var(--dsw-alias-label-danger, #b42318)', fontSize: '13px' } }, error)
          : null,
      );
    }

    function apply(ctx) {
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'ai-phone-qa',
        order: 60,
        label: () => 'AI 真机测试',
      }, section));
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
