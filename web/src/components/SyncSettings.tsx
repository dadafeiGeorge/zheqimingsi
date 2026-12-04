import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Wifi,
} from 'lucide-react'
import { tx, useUiLang } from '../services/i18n'
import { hasNativeSecureStorage, notifyToast, triggerHaptic } from '../services/platform'
import type { SyncClient, SyncSettings as Settings, SyncState } from '../services/sync/client'
import type { SyncVersion } from '../services/sync/protocol'
import { APP_VERSION_LABEL } from '../version'

function normalizeQuickUrl(url: string): string {
  const t = url.trim()
  if (!t) return ''
  try {
    const u = new URL(t)
    u.pathname = u.pathname.replace(/\/?$/, '/')
    return u.href
  } catch {
    return t
  }
}

export function SyncSettings({ client, state }: { client: SyncClient; state: SyncState }) {
  const [lang] = useUiLang()
  const [form, setForm] = useState<Settings>(state.settings)
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [editing, setEditing] = useState(!state.unlocked)
  const [error, setError] = useState('')
  const [probeMsg, setProbeMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [probing, setProbing] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const nativeSecure = hasNativeSecureStorage()

  useEffect(() => {
    setForm((prev) =>
      prev.directory === state.settings.directory &&
      prev.username === state.settings.username &&
      prev.deviceName === state.settings.deviceName &&
      prev.rememberPassword === state.settings.rememberPassword &&
      prev.autoDownloadBooks === state.settings.autoDownloadBooks
        ? prev
        : state.settings
    )
  }, [state.settings])

  // 连接成功后默认折叠为简洁状态卡；未连接或出现认证错误时自动展开
  useEffect(() => {
    if (!state.unlocked) {
      setEditing(true)
    } else if (!state.error) {
      setEditing(false)
    }
  }, [state.unlocked])

  const inputStyle = { backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setForm((old) => ({ ...old, [key]: value }))

  // 若用户改了网址或账号，不再复用旧账号的已存密码
  const profileMatchesSaved =
    Boolean(state.settings.directory) &&
    normalizeQuickUrl(form.directory) === normalizeQuickUrl(state.settings.directory) &&
    form.username === state.settings.username
  const canReusePassword = profileMatchesSaved && (state.hasSavedPassword || state.unlocked)
  const passwordRequired = !canReusePassword

  async function save(e: React.FormEvent) {
    e.preventDefault()
    triggerHaptic()
    setSaving(true)
    setError('')
    setProbeMsg('')
    try {
      await client.configure({ ...form, enabled: true }, password)
      setPassword('')
      setEditing(false)
      notifyToast(tx(lang, '跨设备同步已启用并完成首次同步', 'Cross-device sync enabled'))
    } catch (err: any) {
      setError(err?.message || '保存配置失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleProbe() {
    triggerHaptic()
    setProbing(true)
    setError('')
    setProbeMsg('')
    try {
      const res = await client.testConnection(form, password)
      if (!res.directoryExists) {
        setProbeMsg(
          tx(
            lang,
            '认证成功！目标文件夹尚未在网盘中创建，点击「保存并启用」将自动为您新建该目录并初始化同步。',
            'Authenticated! Target folder does not exist yet — Save & Enable will auto-create it.'
          )
        )
      } else if (!res.exists) {
        setProbeMsg(
          tx(
            lang,
            '连接成功！目标目录已存在但尚未生成同步文件，点击「保存并启用」即可初始化。',
            'Connected! Directory exists with no sync file yet — click Save & Enable to initialize.'
          )
        )
      } else {
        const etagInfo = res.hasEtag
          ? res.isWeakEtag
            ? tx(lang, '检测到弱 ETag（自动兼容）', 'Weak ETag (compatible)')
            : tx(lang, '支持强 ETag 并发保护', 'Strong ETag supported')
          : tx(lang, '无 ETag（自动启用兼容模式）', 'No ETag (compat mode)')
        setProbeMsg(
          tx(
            lang,
            `连接成功！发现远端档案（${res.booksCount} 本书目、${res.recordsCount} 条记录 · ${etagInfo}）。`,
            `Connected! Found remote archive (${res.booksCount} books, ${res.recordsCount} records · ${etagInfo}).`
          )
        )
      }
    } catch (err: any) {
      setError(err?.message || '测试连接失败')
    } finally {
      setProbing(false)
    }
  }

  async function handleLock() {
    triggerHaptic()
    setError('')
    setProbeMsg('')
    await client.lock(true)
    setPassword('')
    setEditing(true)
    notifyToast(tx(lang, '已暂停同步并清除已保存密码', 'Sync paused and saved password cleared'))
  }

  async function handleCleanup() {
    triggerHaptic()
    setCleaning(true)
    setError('')
    try {
      const res = await client.cleanupCloudStorage()
      const total = res.removedTombstones + res.removedBooks + res.removedOrphanFiles
      if (total === 0) {
        notifyToast(tx(lang, '云端目录已十分整洁，暂无可清理的过期记录或孤立文件', 'Cloud directory is already clean'))
      } else {
        notifyToast(
          tx(
            lang,
            `云端清理完成：压缩 ${res.removedTombstones} 条过期删除记录、移除 ${res.removedOrphanFiles} 个孤立图书文件`,
            `Cleaned: ${res.removedTombstones} old tombstones, ${res.removedOrphanFiles} orphan book files`
          )
        )
      }
    } catch (err: any) {
      setError(err?.message || '清理云端冗余失败')
    } finally {
      setCleaning(false)
    }
  }

  async function resolve(row: SyncVersion) {
    triggerHaptic()
    setError('')
    try {
      await client.resolveConflict(row)
      notifyToast(tx(lang, '已保留所选批注版本并同步', 'Selected version kept and synced'))
    } catch (err: any) {
      setError(err?.message || '解决冲突失败')
    }
  }

  return (
    <section className="space-y-2" aria-label={tx(lang, '跨设备续读', 'Cross-device reading')}>
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          <Cloud className="w-3.5 h-3.5" />
          <span>{tx(lang, '跨设备续读（WebDAV 同步）', 'Cross-device Sync (WebDAV)')}</span>
        </div>
        <span
          className="text-[10px] font-mono px-1.5 py-0.5 rounded-md border"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--border)',
            color: 'var(--accent)',
          }}
        >
          {APP_VERSION_LABEL}
        </span>
      </div>

      {/* 已启用时的清爽摘要卡片（默认折叠表单，减少设置页占位） */}
      {state.unlocked && !editing ? (
        <div
          className="rounded-2xl border p-3.5 space-y-2.5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{tx(lang, '跨设备自动同步运行中', 'Cross-device sync active')}</span>
              </div>
              <p className="text-[11px] mt-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                {state.settings.deviceName} · {state.settings.directory}
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {state.lastSuccess
                  ? tx(lang, '上次同步 ', 'Last synced ') + new Date(state.lastSuccess).toLocaleString()
                  : tx(lang, '等待首次同步完成', 'Syncing…')}
                {state.writeMode &&
                  ' · ' +
                    (state.writeMode === 'conditional'
                      ? tx(lang, 'ETag 并发保护', 'ETag protected')
                      : tx(lang, '兼容写入模式', 'Compat mode'))}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic()
                setEditing(true)
              }}
              className="rounded-xl border px-2.5 py-1.5 text-[11px] font-medium inline-flex items-center gap-1 shrink-0 active:scale-95"
              style={inputStyle}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>{tx(lang, '编辑配置', 'Edit')}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
          </div>

          <div className="flex items-center flex-wrap gap-2 pt-1 border-t" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              disabled={state.busy}
              onClick={() => {
                triggerHaptic()
                void client.sync()
              }}
              className="rounded-xl border px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95"
              style={{ ...inputStyle, color: 'var(--accent)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${state.busy ? 'animate-spin' : ''}`} />
              <span>{state.busy ? tx(lang, '同步中…', 'Syncing…') : tx(lang, '立即同步', 'Sync now')}</span>
            </button>

            <button
              type="button"
              disabled={cleaning || state.busy}
              onClick={() => void handleCleanup()}
              className="rounded-xl border px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95"
              style={inputStyle}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{cleaning ? tx(lang, '清理中…', 'Cleaning…') : tx(lang, '清理云端冗余', 'Clean cloud')}</span>
            </button>

            <button
              type="button"
              disabled={state.busy}
              onClick={() => void handleLock()}
              className="rounded-xl border px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95"
              style={inputStyle}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{tx(lang, '暂停并清除密码', 'Pause')}</span>
            </button>
          </div>

          {state.transferStatus && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--accent)' }}>
                <span className="truncate">
                  {state.transferStatus.phase === 'upload'
                    ? tx(lang, `正在上传自导书《${state.transferStatus.title}》`, `Uploading "${state.transferStatus.title}"`)
                    : tx(lang, `正在下载并校验《${state.transferStatus.title}》`, `Downloading "${state.transferStatus.title}"`)}
                  {state.transferStatus.bytes
                    ? ` · ${(state.transferStatus.bytes / (1024 * 1024) >= 1
                        ? (state.transferStatus.bytes / (1024 * 1024)).toFixed(1) + ' MB'
                        : Math.max(1, Math.round(state.transferStatus.bytes / 1024)) + ' KB')}`
                    : ''}
                </span>
                <span className="font-mono shrink-0 ml-2">
                  {state.transferStatus.current}/{state.transferStatus.total}
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    backgroundColor: 'var(--accent)',
                    width: `${Math.max(10, Math.round((state.transferStatus.current / Math.max(1, state.transferStatus.total)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {state.warning && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">{state.warning}</p>
          )}
          {(error || state.error) && (
            <p
              className="text-xs text-red-600 dark:text-red-400 rounded-xl px-3 py-2 border border-red-500/30 bg-red-500/5 leading-relaxed"
              role="alert"
            >
              {error || state.error}
            </p>
          )}
        </div>
      ) : (
        <form
          onSubmit={save}
          className="rounded-2xl border p-3.5 space-y-3"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {tx(
                lang,
                '支持坚果云、Alist、Nextcloud、群晖/飞牛 NAS 等私有 WebDAV 目录，自动同步段落位置、自导书、划线批注（含 AI 问答笔记）、书签、收藏、合集、阅读区与学习足迹。',
                'Use a private WebDAV directory (Nutstore, Alist, Nextcloud, NAS) to sync reading positions, imported books, highlights (incl. AI notes), bookmarks, favorites, collections, zones & study stats.'
              )}
            </p>
            {state.unlocked && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg border px-2 py-1 text-[11px] inline-flex items-center gap-0.5 shrink-0"
                style={inputStyle}
              >
                <span>{tx(lang, '收起', 'Hide')}</span>
                <ChevronUp className="w-3 h-3" />
              </button>
            )}
          </div>

          <label className="block text-xs space-y-1">
            <span className="font-medium">{tx(lang, 'WebDAV 同步目录', 'WebDAV directory')}</span>
            <input
              required
              type="url"
              value={form.directory}
              placeholder="https://dav.jianguoyun.com/dav/哲启明思/"
              onChange={(e) => update('directory', e.target.value)}
              className="w-full border rounded-xl px-3 py-2 text-xs outline-none focus:ring-2"
              style={inputStyle}
            />
          </label>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-xs space-y-1">
              <span className="font-medium">{tx(lang, '账号 / 邮箱', 'Username')}</span>
              <input
                autoComplete="username"
                value={form.username}
                placeholder={tx(lang, '例如 user@example.com', 'e.g. user@example.com')}
                onChange={(e) => update('username', e.target.value)}
                className="w-full border rounded-xl px-3 py-2 text-xs outline-none focus:ring-2"
                style={inputStyle}
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium">{tx(lang, '本机设备名称', 'Device name')}</span>
              <input
                required
                value={form.deviceName}
                placeholder={tx(lang, '例如 Windows 电脑 / 我的手机', 'e.g. Windows PC / My Phone')}
                onChange={(e) => update('deviceName', e.target.value)}
                className="w-full border rounded-xl px-3 py-2 text-xs outline-none focus:ring-2"
                style={inputStyle}
              />
            </label>
          </div>

          <label className="block text-xs space-y-1">
            <span className="font-medium">{tx(lang, 'WebDAV 应用密码', 'App password')}</span>
            <div className="relative">
              <input
                required={passwordRequired}
                type={showPwd ? 'text' : 'password'}
                autoComplete="off"
                value={password}
                placeholder={
                  canReusePassword
                    ? tx(lang, '已安全保存应用密码（留空沿用，或输入新密码更新）', 'Password saved securely (leave blank to keep)')
                    : tx(lang, '填写网盘专用应用密码（非登录密码）', 'Enter WebDAV app-specific password')
                }
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border rounded-xl pl-3 pr-9 py-2 text-xs outline-none focus:ring-2"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={showPwd ? '隐藏密码' : '显示密码'}
              >
                {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </label>

          {/* 实用开关 */}
          <div
            className="rounded-xl border p-2.5 space-y-2"
            style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
          >
            <label className="flex items-start gap-2.5 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={form.rememberPassword}
                onChange={(e) => update('rememberPassword', e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <div className="min-w-0">
                <div className="font-medium flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>{tx(lang, '安全记住应用密码（重启自动同步，免重复输入）', 'Remember app password securely')}</span>
                </div>
                <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {nativeSecure
                    ? tx(
                        lang,
                        '桌面端使用 Windows DPAPI 加密，手机端使用 Android KeyStore AES-GCM 硬件加密存储，按账号与目录隔离。',
                        'Encrypted via OS secure storage (Windows DPAPI / Android KeyStore AES-GCM), scoped per account.'
                      )
                    : tx(lang, '浏览器预览模式下保存于本机存储，可随时点击「暂停并清除密码」删除。', 'Stored locally in browser; clear anytime.')}
                </p>
              </div>
            </label>

            <label
              className="flex items-start gap-2.5 cursor-pointer text-xs pt-1.5 border-t"
              style={{ borderColor: 'var(--border)' }}
            >
              <input
                type="checkbox"
                checked={form.autoDownloadBooks}
                onChange={(e) => update('autoDownloadBooks', e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <div className="min-w-0">
                <div className="font-medium">
                  {tx(lang, '自动下载全部远端自导书', 'Auto-download all remote imported books')}
                </div>
                <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {tx(
                    lang,
                    '默认关闭（推荐）：仅在书架点击「下载并继续」时按需下载对应自导书，节省手机流量与空间。',
                    'Off by default (recommended): download remote books on demand from the shelf bar.'
                  )}
                  {state.remoteBooksAvailable > 0 &&
                    tx(
                      lang,
                      `（当前远端有 ${state.remoteBooksAvailable} 本自导书待按需下载）`,
                      ` (${state.remoteBooksAvailable} remote book(s) available on demand)`
                    )}
                </p>
              </div>
            </label>
          </div>

          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {tx(
              lang,
              '隐私保障：绝不上传 AI、翻译、语音 API 密钥。局域网 NAS 允许 HTTP，公网目录强制 HTTPS；对坚果云已内置防限流退避与自动建目录。',
              'Privacy: AI/translation/TTS keys are never uploaded. LAN NAS supports HTTP; public URLs require HTTPS.'
            )}
          </p>

          <div className="flex gap-2 flex-wrap">
            <button
              type="submit"
              disabled={saving || state.busy || probing}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50 active:scale-95 transition-transform"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {saving ? tx(lang, '正在连接…', 'Connecting…') : tx(lang, '保存并启用', 'Save & enable')}
            </button>

            <button
              type="button"
              disabled={probing || saving || state.busy || !form.directory.trim()}
              onClick={() => void handleProbe()}
              className="rounded-xl border px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95 transition-transform"
              style={inputStyle}
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{probing ? tx(lang, '检测中…', 'Testing…') : tx(lang, '测试连接', 'Test connection')}</span>
            </button>

            <button
              type="button"
              disabled={!state.unlocked || state.busy}
              onClick={() => {
                triggerHaptic()
                void client.sync()
              }}
              className="rounded-xl border px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95 transition-transform"
              style={inputStyle}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${state.busy ? 'animate-spin' : ''}`} />
              <span>{state.busy ? tx(lang, '同步中…', 'Syncing…') : tx(lang, '立即同步', 'Sync now')}</span>
            </button>

            {state.unlocked && (
              <button
                type="button"
                disabled={cleaning || state.busy}
                onClick={() => void handleCleanup()}
                className="rounded-xl border px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95 transition-transform"
                style={inputStyle}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{cleaning ? tx(lang, '清理中…', 'Cleaning…') : tx(lang, '清理云端冗余', 'Clean cloud')}</span>
              </button>
            )}

            {(state.unlocked || state.hasSavedPassword) && (
              <button
                type="button"
                disabled={state.busy}
                onClick={() => void handleLock()}
                className="rounded-xl border px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95 transition-transform"
                style={inputStyle}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{tx(lang, '暂停并清除密码', 'Pause & clear password')}</span>
              </button>
            )}
          </div>

          {/* 状态行 */}
          <div
            className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] pt-1 border-t"
            role="status"
            style={{ color: 'var(--text-muted)', borderColor: 'var(--border)' }}
          >
            <span
              className="inline-flex items-center gap-1 font-medium"
              style={{ color: state.unlocked ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              {state.unlocked ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Cloud className="w-3.5 h-3.5" />}
              {state.unlocked
                ? tx(lang, '同步已启用', 'Sync active')
                : state.settings.enabled
                ? tx(lang, '等待输入密码解锁同步', 'Enter password to unlock')
                : tx(lang, '尚未启用云同步', 'Sync disabled')}
            </span>
            {state.lastSuccess && (
              <span>
                · {tx(lang, '上次成功 ', 'Last synced ')}
                {new Date(state.lastSuccess).toLocaleString()}
              </span>
            )}
            {state.writeMode && (
              <span>
                ·{' '}
                {state.writeMode === 'conditional'
                  ? tx(lang, 'ETag 并发保护', 'ETag protected')
                  : tx(lang, '兼容写入模式', 'Compat write mode')}
              </span>
            )}
          </div>

          {state.transferStatus && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--accent)' }}>
                <span className="truncate">
                  {state.transferStatus.phase === 'upload'
                    ? tx(lang, `正在上传自导书《${state.transferStatus.title}》`, `Uploading "${state.transferStatus.title}"`)
                    : tx(lang, `正在下载并校验《${state.transferStatus.title}》`, `Downloading "${state.transferStatus.title}"`)}
                  {state.transferStatus.bytes
                    ? ` · ${(state.transferStatus.bytes / (1024 * 1024) >= 1
                        ? (state.transferStatus.bytes / (1024 * 1024)).toFixed(1) + ' MB'
                        : Math.max(1, Math.round(state.transferStatus.bytes / 1024)) + ' KB')}`
                    : ''}
                </span>
                <span className="font-mono shrink-0 ml-2">
                  {state.transferStatus.current}/{state.transferStatus.total}
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    backgroundColor: 'var(--accent)',
                    width: `${Math.max(10, Math.round((state.transferStatus.current / Math.max(1, state.transferStatus.total)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {probeMsg && (
            <p
              className="text-xs rounded-xl px-3 py-2 border leading-relaxed"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              {probeMsg}
            </p>
          )}

          {state.warning && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">{state.warning}</p>
          )}

          {(error || state.error) && (
            <p
              className="text-xs text-red-600 dark:text-red-400 rounded-xl px-3 py-2 border border-red-500/30 bg-red-500/5 leading-relaxed"
              role="alert"
            >
              {error || state.error}
            </p>
          )}
        </form>
      )}

      {/* 双端并发批注/书签冲突手动选择区 */}
      {state.conflicts.length > 0 && (
        <div
          className="rounded-2xl border p-3.5 space-y-3"
          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-card)' }}
        >
          <div className="flex items-start gap-2 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500 mt-0.5" />
            <div>
              <p className="font-semibold">
                {tx(
                  lang,
                  `发现 ${state.conflicts.length} 条批注或书签并发修改`,
                  `${state.conflicts.length} concurrent annotation conflict(s)`
                )}
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {tx(
                  lang,
                  '以下内容在两台设备上分别修改过，请选择需要保留的版本，选定后将同步收敛到所有设备。',
                  'Edited independently on multiple devices. Choose which version to keep.'
                )}
              </p>
            </div>
          </div>

          {state.conflicts.map((group) => (
            <div key={group[0].id} className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
              {group.map((row) => (
                <div
                  key={JSON.stringify(row.clock)}
                  className="flex items-start gap-2.5 text-xs rounded-xl border p-2.5"
                  style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-[11px]" style={{ color: 'var(--accent)' }}>
                      {row.deviceName} · {new Date(row.at).toLocaleString()}
                    </p>
                    <p className="whitespace-pre-wrap break-words mt-1 leading-relaxed">
                      {row.deleted
                        ? tx(lang, '【该设备已删除此条目】', '[Deleted on this device]')
                        : String(row.data?.note || row.data?.text || row.data?.excerpt || '').slice(0, 400)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={state.busy}
                    onClick={() => void resolve(row)}
                    className="border rounded-xl px-2.5 py-1.5 text-[11px] font-medium shrink-0 disabled:opacity-50 active:scale-95"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--accent)',
                      backgroundColor: 'var(--bg-card)',
                    }}
                  >
                    {tx(lang, '保留此版本', 'Keep')}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
