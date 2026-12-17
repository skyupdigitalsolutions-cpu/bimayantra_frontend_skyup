// CA1 Campaigns overview · CA2 Campaign detail — connections, campaign KPIs, failed submissions, leads per day.
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import Icon from '../components/Icon'
import { cx } from '../components/ui'
import { Header, HeadButton, SmallButton, SegTabs, DataTable, StatusChip, RowChevron, StatTile, Panel, PanelHead } from '../screens/catalogue/_parts'
import { matchesQuery, useHeaderSearch } from '../screens/tasks/_filter'
import { api, useQuery } from '../api'
import { fmtDate, fmtDateTime, fmtMoney, fmtMobile } from '../api/format'
import { ActionDialog, Field, ErrorNote, useAct, label } from './kit'
import { useToast } from '../components/LiveToast'
import { LoadingPanel, ErrorPanel } from './common'
import { LeadAnswersDialog } from './CampaignSetup'
import { ConnectDialog, ConnectionSettingsDialog, useConnectReturn, START_LABEL } from './CampaignConnect'

const CH = {
  META: { name: 'Meta Ads', sub: 'Facebook and Instagram lead forms', icon: 'chart', bg: 'bg-[#e8f0fd]', oauth: 'meta' },
  GOOGLE: { name: 'Google Ads', sub: 'Lead form extensions', icon: 'search', bg: 'bg-[#fde8ec]', oauth: 'google' },
  LINKEDIN: { name: 'LinkedIn Ads', sub: 'Lead Gen Forms', icon: 'users', bg: 'bg-[#eef1f5]', oauth: 'linkedin' },
  WEBSITE: { name: 'Website form', sub: 'Your site or landing page', icon: 'grid', bg: 'bg-[#f0ecfb]', oauth: null },
}
function useCopy() {
  const { toast } = useToast()
  return async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied.`) } catch { toast(`Couldn’t copy. Select the ${what.toLowerCase()} and copy it yourself.`, 'error') }
  }
}
const STATUS_TONE = { CONNECTED: 'green', ACTIVE: 'green', RECONNECT_NEEDED: 'amber', DISCONNECTED: 'neutral', NOT_SYNCING: 'amber', TURNED_OFF: 'neutral', PAUSED: 'amber' }

export function LiveCampaigns() {
  const [channel, setChannel] = useState('all')
  const [q, clearQ] = useHeaderSearch()
  useConnectReturn()
  const conns = useQuery('campaigns:connections', () => api.campaigns.connections())
  const platforms = useQuery('campaigns:platforms', () => api.campaigns.platforms())
  const camps = useQuery('campaigns:list', () => api.campaigns.list())
  const failed = useQuery('campaigns:failed', () => api.campaigns.submissions({ status: 'FAILED' }))
  // ?connect=META (from the Connection guide) opens that channel's Connect form once
  const [sp, setSp] = useSearchParams()
  const [dlg, setDlg] = useState(() => (CH[sp.get('connect')] ? { channel: sp.get('connect') } : null))
  useEffect(() => { if (sp.get('connect')) { const n = new URLSearchParams(sp); n.delete('connect'); setSp(n, { replace: true }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const { act, busy } = useAct()
  const rows = (camps.data || []).filter((r) => (channel === 'all' || r.channel === channel) && matchesQuery(q, r.name, r.channel, r.status, r.category))
  const all = camps.data || []
  const sum = (k) => all.reduce((a, r) => a + (r[k] || 0), 0)
  const spend = all.reduce((a, r) => a + (r.spend || 0), 0)
  const stats = [
    { key: 'l', bg: 'bg-blue-100', icon: 'user-plus', label: 'Leads from campaigns', value: sum('leads'), note: `${sum('newToday')} new today` },
    { key: 'c', bg: 'bg-mint-100', icon: 'check', label: 'Converted', value: sum('converted'), note: sum('leads') ? `${Math.round((sum('converted') * 100) / sum('leads'))}% of leads` : '—' },
    { key: 's', bg: 'bg-amber-100', icon: 'card', label: 'Ad spend', value: spend ? fmtMoney(spend) : '—', note: spend && sum('leads') ? `${fmtMoney(spend / sum('leads'))} per lead` : 'From connected ad accounts' },
    { key: 'f', bg: 'bg-pink-100', icon: 'alert', label: 'Not imported', value: (failed.data || []).length, note: (failed.data || []).length ? 'Retry below' : 'Nothing failed' },
  ]
  /** Sign in again on a connection whose access expired (Meta / LinkedIn). New connections open the connect form. */
  const signInAgain = (c) => act(() => api.campaigns.startOAuth(CH[c.channel].oauth, { connectionId: c.id }), { success: false, onDone: (r) => r?.data?.url && window.location.assign(r.data.url) })
  const columns = [
    { key: 'name', label: 'Campaign or form', width: 330, render: (r) => <div className="flex items-center gap-3"><span className={cx('flex size-9 items-center justify-center rounded-full', CH[r.channel]?.bg)}><Icon name={CH[r.channel]?.icon ?? 'chart'} size={16} /></span><div className="flex min-w-0 flex-col"><p className="truncate text-[14px] font-bold text-ink">{r.name}</p><p className="text-[12px] font-medium text-muted">{CH[r.channel]?.name}{r.category ? ` · ${r.category}` : ''}{r.statusReason ? ` · ${r.statusReason}` : ''}</p></div></div> },
    { key: 'leads', label: 'Leads', width: 90 },
    { key: 'newToday', label: 'Today', width: 80 },
    { key: 'converted', label: 'Converted', width: 100 },
    { key: 'spend', label: 'Spend', width: 120, render: (r) => (r.spend != null ? fmtMoney(r.spend) : '—') },
    { key: 'last', label: 'Last lead', width: 140, render: (r) => (r.lastLeadAt ? fmtDate(r.lastLeadAt, { year: false }) : '—') },
    { key: 'status', label: 'Status', width: 120, render: (r) => <StatusChip tone={STATUS_TONE[r.status] ?? 'neutral'}>{label(r.status)}</StatusChip> },
    { key: 'go', label: '', width: 30, render: (_r, hot) => <RowChevron on={hot} /> },
  ]
  if (camps.error && !camps.data) return <ErrorPanel active="campaigns" error={camps.error} />
  return (
    <AppLayout active="campaigns">
      <Header breadcrumb="CAMPAIGNS" title="Campaigns" subtitle="Leads from your ads and website arrive here on their own, in your pipeline." actions={<HeadButton variant="white" icon="list" to="/campaigns/guide">Connection guide</HeadButton>} />
      <div className="mt-[13px] flex gap-5">{stats.map((s) => <StatTile key={s.key} {...s} />)}</div>
      {conns.error && <div className="mt-6"><ErrorNote error={{ message: `Couldn’t load your connections: ${conns.error.message}` }} /></div>}
      <div className="mt-6 flex gap-4">
        {Object.entries(CH).map(([ch, d]) => {
          const list = (conns.data || []).filter((x) => x.channel === ch)
          return (
            <div key={ch} className="flex min-w-0 flex-1 basis-0 flex-col gap-3 rounded-[26px] bg-white p-5 shadow-[0px_8px_24px_-10px_rgba(19,41,75,0.1)]">
              <div className="flex items-center gap-3"><span className={cx('flex size-10 shrink-0 items-center justify-center rounded-full', d.bg)}><Icon name={d.icon} size={18} /></span><div className="flex min-w-0 flex-1 flex-col"><p className="text-[14px] font-bold text-ink">{d.name}</p><p className="truncate text-[11px] font-medium text-muted">{d.sub}</p></div></div>
              {list.map((c) => (
                <div key={c.id} className="flex flex-col gap-2 rounded-[18px] bg-panel p-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-[13px] font-bold text-ink" title={c.name}>{c.name}</p>
                    <StatusChip tone={STATUS_TONE[c.status] ?? 'neutral'}>{label(c.status)}</StatusChip>
                  </div>
                  <p className="text-[11px] font-medium text-muted">
                    {c.lastLeadAt ? `Last lead ${fmtDate(c.lastLeadAt, { year: false })}` : 'No leads yet'} · Starts as {START_LABEL[c.defaultStatus] ?? 'New'}{c.category ? ` · ${c.category}` : ''}
                    {c.campaignFilter?.length ? ` · ${c.campaignFilter.length} campaign filter` : ''}{c.formFilter?.length ? ` · ${c.formFilter.length} form filter` : ''}
                  </p>
                  {/* why it stopped, in the platform's words; and, for own-app tokens, when the token stops working */}
                  {c.status === 'RECONNECT_NEEDED' && c.lastError && <p className="text-[11px] font-semibold leading-4 text-[#8a5a12]" title={c.lastError}>{c.channel === 'META' ? 'Meta' : c.channel === 'LINKEDIN' ? 'LinkedIn' : 'Google'}: {c.lastError}</p>}
                  {c.status === 'CONNECTED' && c.mode === 'MANUAL' && c.tokenExpiresAt && <p className="text-[11px] font-medium text-muted">Token works till {fmtDate(c.tokenExpiresAt)}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {c.status === 'CONNECTED' && c.channel !== 'WEBSITE' && <SmallButton variant="outline" icon="refresh" disabled={busy} onClick={() => act(() => api.campaigns.syncNow(c.id), { invalidates: ['campaigns'] })}>Sync</SmallButton>}
                    {c.status === 'RECONNECT_NEEDED' && (c.mode === 'MANUAL'
                      ? <SmallButton variant="navy" onClick={() => setDlg({ settings: c })}>Update token</SmallButton>
                      : <SmallButton variant="navy" disabled={busy} onClick={() => signInAgain(c)}>Sign in again</SmallButton>)}
                    <SmallButton variant="outline" icon="settings" onClick={() => setDlg({ settings: c })}>Settings</SmallButton>
                    <SmallButton variant="outline" icon="list" to={`/campaigns/setup/${c.id}`}>Forms</SmallButton>
                    {c.keyLast4 && <SmallButton variant="ghost" icon="lock" onClick={() => setDlg({ rotate: c })}>Key …{c.keyLast4}</SmallButton>}
                    {c.status === 'DISCONNECTED'
                      ? <SmallButton variant="outline" disabled={busy} onClick={() => act(() => api.campaigns.reconnect(c.id, {}), { invalidates: ['campaigns'] })}>Turn on</SmallButton>
                      : <SmallButton variant="danger" disabled={busy} onClick={() => setDlg({ disconnect: c })}>Turn off</SmallButton>}
                  </div>
                </div>
              ))}
              {conns.error ? <span className="text-[12px] font-medium text-muted">Status unavailable</span>
                : conns.loading && !conns.data ? <span className="text-[12px] font-medium text-muted">Loading…</span>
                  : <SmallButton variant={list.length ? 'outline' : 'navy'} icon="plus" className="self-start" onClick={() => setDlg({ channel: ch })}>{list.length ? 'Add another' : 'Connect'}</SmallButton>}
            </div>
          )
        })}
      </div>
      <div className="mt-6 flex items-center gap-3">
      <SegTabs items={[{ key: 'all', label: 'All' }, ...Object.keys(CH).map((k) => ({ key: k, label: CH[k].name, count: all.filter((r) => r.channel === k).length }))]} value={channel} onChange={setChannel} />
        <button type="button" onClick={() => setDlg({ badges: true })} className="ml-auto flex items-center gap-1.5 text-[12px] font-semibold text-blue hover:underline"><Icon name="alert" size={13} />What do the statuses mean?</button>
      </div>
      <DataTable className="mt-5 w-[1180px]" columns={columns} rows={rows} rowTo={(r) => `/campaigns/${r.id}`} empty={camps.loading ? 'Loading…' : q.trim() ? `No campaigns match “${q.trim()}”.` : 'No campaigns yet. Connect a channel above.'} onClear={q.trim() ? clearQ : undefined} />
      {(failed.data || []).length > 0 && (
        <Panel className="mt-6 flex w-[1180px] flex-col gap-3">
          <PanelHead title="Leads not imported" subtitle="Kept with the reason. Retry after fixing the cause." />
          {failed.data.map((s) => (
            <div key={s.id} className="flex items-center gap-3 border-t border-line pt-3 text-[13px] first:border-0 first:pt-0">
              <span className="w-[130px] font-semibold text-ink">{CH[s.channel]?.name ?? s.channel}</span>
              <span className="flex-1 truncate font-medium text-muted">{s.formName ?? ''} · {s.reason ?? s.error ?? ''}</span>
              <span className="font-medium text-muted">{fmtDateTime(s.createdAt)}</span>
              <SmallButton variant="outline" icon="refresh" disabled={busy} onClick={() => act(() => api.campaigns.retrySubmission(s.id), { invalidates: ['campaigns', 'leads'] })}>Retry</SmallButton>
            </div>
          ))}
        </Panel>
      )}
      {dlg?.channel && <ConnectDialog channel={dlg.channel} platforms={platforms.data} onClose={() => setDlg(null)} />}
      {dlg?.settings && <ConnectionSettingsDialog c={dlg.settings} onClose={() => setDlg(null)} />}
      {dlg?.rotate && <RotateDialog c={dlg.rotate} onClose={() => setDlg(null)} />}
      {dlg?.badges && <BadgesLegend onClose={() => setDlg(null)} />}
      {dlg?.disconnect && <DisconnectDialog campaign={dlg.disconnect} onClose={() => setDlg(null)} />}
    </AppLayout>
  )
}

function RotateDialog({ c, onClose }) {
  const copy = useCopy()
  const [key, setKey] = useState(null)
  const { act, busy, error } = useAct()
  return (
    <ActionDialog title="Replace the key?" body={key ? 'Copy the new key now. The old key stops working.' : 'The old key stops working at once. Update it where you pasted it.'} icon="lock" confirm={key ? undefined : 'Replace key'} busy={busy} error={error}
      onConfirm={key ? undefined : () => act(() => api.campaigns.rotateKey(c.id), { invalidates: ['campaigns'], quiet: true, onDone: (r) => setKey(r.data.key) })} onClose={onClose}>
      {key && <Field label="New key" value={key} onChange={() => {}} readOnly />}
      {key && <SmallButton variant="navy" icon="lock" className="self-start" onClick={() => copy(key, 'Key')}>Copy key</SmallButton>}
    </ActionDialog>
  )
}

export function LiveCampaignDetail() {
  const [answers, setAnswers] = useState(null) // CC1–CC3
  const { id } = useParams()
  const d = useQuery(['campaign', id], () => api.campaigns.get(id))
  const leads = useQuery(['campaign', id, 'leads'], () => api.campaigns.leads(id))
  if (d.error) return <ErrorPanel active="campaigns" error={d.error} back="/campaigns" />
  if (!d.data) return <LoadingPanel active="campaigns" />
  const c = d.data
  const perDay = c.leadsPerDay ?? []
  const byAd = c.leadsByAd ?? []
  const max = Math.max(1, ...perDay.map((x) => x.leads || 0))
  const stats = [
    { key: 'l', bg: 'bg-blue-100', icon: 'user-plus', label: 'Leads', value: c.leads, note: `${c.newToday} today` },
    { key: 'c', bg: 'bg-mint-100', icon: 'check', label: 'Converted', value: c.converted, note: c.conversionRate != null ? `${c.conversionRate}% conversion` : '—' },
    { key: 's', bg: 'bg-amber-100', icon: 'card', label: 'Spend', value: c.spend != null ? fmtMoney(c.spend) : '—', note: c.costPerLead != null ? `${fmtMoney(c.costPerLead)} per lead` : 'Not synced' },
    { key: 't', bg: 'bg-pink-100', icon: 'clock', label: 'Last lead', value: c.lastLeadAt ? fmtDate(c.lastLeadAt, { year: false }) : '—', note: label(c.status) },
  ]
  const LS = { NEW: 'sky', CONTACTED: 'violet', QUALIFIED: 'green', FOLLOW_UP: 'amber', CONVERTED: 'green', LOST: 'neutral' }
  return (
    <AppLayout active="campaigns">
      <Header back="/campaigns" breadcrumb={`CAMPAIGNS  /  ${c.name.toUpperCase()}`} title={c.name} titleExtra={<StatusChip tone={STATUS_TONE[c.status] ?? 'neutral'}>{label(c.status)}</StatusChip>} subtitle={CH[c.channel]?.name ?? c.channel} />
      <div className="mt-[13px] flex gap-5">{stats.map((s) => <StatTile key={s.key} {...s} />)}</div>
      <div className="mt-6 flex items-start gap-6">
        <div className="flex w-[756px] flex-col gap-5">
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Leads per day" subtitle="Last 14 days" />
            <div className="flex h-[140px] items-end gap-2">
              {!perDay.length && <p className="self-center text-[13px] font-medium text-muted">No leads in the last 14 days.</p>}
              {perDay.map((x) => (
                <div key={x.date} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] font-bold text-ink">{x.leads || ''}</span>
                  <span className="w-full rounded-t-[6px] bg-[#1f5fd6]" style={{ height: `${((x.leads || 0) / max) * 100}px`, minHeight: 2 }} />
                  <span className="text-[9px] font-medium text-muted">{String(x.date ?? '').slice(8)}</span>
                </div>
              ))}
            </div>
          </Panel>
          <Panel className="flex flex-col gap-2">
            <PanelHead title="Leads" subtitle={`${(leads.data || []).length} from this ${c.kind === 'FORM' ? 'form' : 'campaign'}`} />
            {leads.loading && !leads.data && <p className="text-[13px] font-medium text-muted">Loading leads…</p>}
            {leads.data && !leads.data.length && <p className="text-[13px] font-medium text-muted">No leads from this {c.kind === 'FORM' ? 'form' : 'campaign'} yet.</p>}
            {(leads.data || []).map((l) => (
              // One row per person: a lead, or an existing customer whose mobile the form matched
              <Link key={l.submissionId} to={l.kind === 'CUSTOMER' ? `/customers/${l.customerId}` : `/leads/${l.leadId}`} className="flex items-center gap-3 rounded-[12px] px-2 py-2 text-[13px] hover:bg-panel-2">
                <span className="flex-1 font-semibold text-ink">{l.name} <span className="font-medium text-muted">· {l.number} · {fmtMobile(l.mobile)}</span></span>
                {l.submissions > 1 && <span className="text-[12px] font-medium text-muted">Sent {l.submissions} times</span>}
                {l.kind === 'CUSTOMER'
                  ? <StatusChip tone="neutral">Existing customer</StatusChip>
                  : <>
                      {l.linkedToExisting && <StatusChip tone="neutral">Existing lead</StatusChip>}
                      <StatusChip tone={LS[l.leadStatus] ?? 'neutral'}>{label(l.leadStatus)}</StatusChip>
                    </>}
                <button type="button" onClick={(e) => { e.preventDefault(); setAnswers(l) }} className="rounded-[12px] px-2 py-1 text-[12px] font-semibold text-blue hover:bg-blue-50">Answers</button>
                <span className="w-[90px] text-right font-medium text-muted">{fmtDate(l.at, { year: false })}</span>
              </Link>
            ))}
          </Panel>
        </div>
        <div className="flex w-[400px] flex-col gap-5">
          <Panel className="flex flex-col gap-2">
            <PanelHead title="Leads by ad" />
            {byAd.map((a) => <div key={a.adId} className="flex justify-between text-[13px]"><span className="truncate font-semibold text-ink">{a.name ?? a.adId}{a.adSetName ? ` · ${a.adSetName}` : ''}</span><span className="font-bold text-ink">{a.leads}</span></div>)}
            {!byAd.length && <p className="text-[13px] font-medium text-muted">No ad breakdown for this source.</p>}
          </Panel>
          <ErrorNote error={leads.error} />
        </div>
      </div>
      {answers && <LeadAnswersDialog leadId={answers.leadId} customerId={answers.customerId} name={answers.name} onClose={() => setAnswers(null)} />}
    </AppLayout>
  )
}
/* ═════════════ Campaign state banners (Figma CB0–CB10) ═════════════ */

function BadgesLegend({ onClose }) {
  return (
    <ActionDialog title="What the statuses mean" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {[['Connected', 'green', 'Working. New leads arrive in your pipeline on their own.'],
          ['Active', 'green', 'The campaign or form is running and can send leads.'],
          ['Reconnect needed', 'amber', 'The sign-in expired or access was removed. Use “Sign in again”.'],
          ['Not syncing', 'amber', 'Leads stopped arriving. Try “Sync now”, then check the connection guide.'],
          ['Paused', 'amber', 'Paused on the ad platform. Resume it there.'],
          ['Turned off', 'neutral', 'You turned this form off. Turn it on from Forms and fields.'],
          ['Disconnected', 'neutral', 'No new leads arrive. Existing leads stay. Use “Turn on” to reconnect.'],
        ].map(([l, tone, desc]) => (
          <div key={l} className="flex items-start gap-3">
            <span className="w-[140px] shrink-0"><StatusChip tone={tone}>{l}</StatusChip></span>
            <p className="flex-1 text-[13px] font-medium text-muted">{desc}</p>
          </div>
        ))}
      </div>
    </ActionDialog>
  )
}

function DisconnectDialog({ campaign, onClose }) {
  const { act, busy, error } = useAct()
  const save = () => act(() => api.campaigns.disconnect(campaign.id, {}), { invalidates: ['campaigns'], onDone: onClose })
  return (
    <ActionDialog title={`Turn off ${CH[campaign.channel]?.name ?? 'this connection'}?`}
      body="New leads stop arriving. Existing leads and their data stay."
      confirm="Turn off" tone="danger" busy={busy} error={error} onConfirm={save} onClose={onClose} />
  )
}