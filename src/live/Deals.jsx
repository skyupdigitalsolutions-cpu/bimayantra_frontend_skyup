// 10 Products library · 10c Product detail · 07L Quotations · Quotation detail · Proposals · Proposal detail — live API.
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import Icon from '../components/Icon'
import { cx } from '../components/ui'
import { Header, HeadButton, SmallButton, SegTabs, DataTable, StatusChip, RowChevron, IdCell, Panel, PanelHead, RingAvatar } from '../screens/catalogue/_parts'
import { matchesQuery, useHeaderSearch } from '../screens/tasks/_filter'
import { api, useQuery, useDebounced } from '../api'
import { useAuth } from '../auth/AuthProvider'
import { avatarClass, fmtDate, fmtDateTime, fmtMoney, initials } from '../api/format'
import { ActionDialog, Field, useAct, label, dmy, ErrorNote } from './kit'
import { LoadingPanel, ErrorPanel } from './common'
import { CancelProposalDialog } from './ProposalWizard'
import { PaymentActions, PaymentStateDialog } from './PaymentStates'
import { Breakdown } from './QuotationWizard'
import { useToast } from '../components/LiveToast'

/* ═════════════ 10 · Products library ═════════════ */
// Lives in ./ProductsLibrary (design 38:3490: variant picker, key-feature tiles, compare tray); re-exported for routes.
export { LiveProducts } from './ProductsLibrary'

/* ═════════════ 10c · Product detail ═════════════ */
// Redesign (client report, Nov 2026): features grouped as in the template, values with their units, empty rows behind
// a toggle, the brochure's words one tap away, how each feature is offered, and the category's own details.
const GROUP_ORDER = ['Coverage', 'Waiting periods', 'Limits and sub-limits', 'Benefits', 'Exclusions', 'Other']
const COVER_TAG = { BUILT_IN: ['In base plan', 'bg-[#e7f4ee] text-[#127650]'], ADD_ON: ['Optional cover', 'bg-[#fff4e0] text-[#9a5b00]'], NOT_COVERED: ['Not covered', 'bg-[#fbebec] text-[#b4323c]'] }
const NOT_STATED = 'Not stated by insurer'
/** ₹5 L, ₹7.5 L, ₹1 Cr: sum-insured options read at a glance. */
const lakhs = (n) => (n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(2)} L` : fmtMoney(n))
/** A feature value with its unit (the template's data type). */
function featureText(x, dataType) {
  if (x == null) return null
  const val = typeof x === 'object' ? x.value : x
  if (val === null || val === undefined || val === '') return x?.cover === 'NOT_COVERED' ? 'No' : null
  if (val === NOT_STATED) return NOT_STATED
  if (val === true) return 'Yes'
  if (val === false) return 'No'
  if (Array.isArray(val)) return val.join(', ')
  const n = typeof val === 'number' ? val : null
  if (n !== null) {
    if (dataType === 'Days') return `${n} day${n === 1 ? '' : 's'}`
    if (dataType === 'Months') return `${n} month${n === 1 ? '' : 's'}`
    if (dataType === 'Years') return `${n} year${n === 1 ? '' : 's'}`
    if (dataType === 'Percentage') return `${n}%`
    if (dataType === 'Amount in ₹') return fmtMoney(n)
  }
  return String(val)
}
/** A category detail (productForms.ts field) as text. */
function detailText(f, v) {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null
  if (f.type === 'YES_NO') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.join(', ')
  if (f.type === 'AMOUNT') return fmtMoney(v)
  if (f.type === 'PERCENT') return `${v}%`
  if (f.type === 'DAYS') return `${v} days`
  if (f.type === 'YEARS') return `${v} years`
  return String(v)
}

function FeatureRow({ name, printedName, x, dataType }) {
  const [open, setOpen] = useState(false)
  const text = featureText(x, dataType)
  const o = x && typeof x === 'object' ? x : {}
  const tag = COVER_TAG[o.cover]
  return (
    <div className="flex flex-col gap-1 border-t border-line pt-3 first:border-0 first:pt-0 sm:flex-row sm:items-start sm:gap-4">
      <div className="flex shrink-0 flex-col gap-0.5 sm:w-[240px]">
        <p className="text-[13px] font-semibold text-muted">{name}</p>
        {printedName && printedName.toLowerCase() !== String(name).toLowerCase() && <p className="text-[11px] font-medium text-faint">In the brochure: {printedName}</p>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={cx('text-[14px] font-semibold', text === NOT_STATED ? 'font-medium text-muted' : 'text-ink')}>{text ?? '—'}</p>
          {tag && <span className={cx('rounded-full px-2 py-[1px] text-[11px] font-bold', tag[1])}>{tag[0]}</span>}
        </div>
        {o.asPrinted && (
          <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1 self-start text-[11px] font-semibold text-[#5b3fb8]" aria-expanded={open}>
            <Icon name="sparkle" size={11} />{open ? 'Hide brochure wording' : 'Brochure wording'}{o.page ? ` · page ${o.page}` : ''}
          </button>
        )}
        {open && o.asPrinted && <p className="rounded-[10px] bg-panel px-3 py-2 text-[12px] leading-[17px] font-medium text-muted italic">“{o.asPrinted}”</p>}
      </div>
    </div>
  )
}

export function LiveProductDetail() {
  const { id } = useParams()
  const { user: me } = useAuth()
  const q = useQuery(['product', id], () => api.products.get(id))
  const comm = useQuery(['product', id, 'commercials'], () => api.products.commercials(id))
  const [variant, setVariant] = useState(0)
  const [dlg, setDlg] = useState(null)
  const [showEmpty, setShowEmpty] = useState(false)
  if (q.error) return <ErrorPanel active="products" error={q.error} back="/products" />
  if (!q.data) return <LoadingPanel active="products" />
  const p = q.data
  const d = p.publishedVersion?.data ?? {}
  const v = p.variants?.[variant]
  const valueOf = (key) => v?.features?.[key] ?? d.features?.[key]
  // Template features, then the product's own ones (their values are in features under their key)
  const rows = [
    ...(p.features || []).map((f) => ({ key: f.key, name: f.name ?? f.key, group: f.group || 'Other', dataType: f.dataType })),
    ...(p.customFeatures || []).map((c) => ({ key: c.key, name: c.name ?? c.key, group: 'Other benefits', dataType: c.dataType ?? 'Text' })),
  ].map((r) => ({ ...r, x: valueOf(r.key), text: featureText(valueOf(r.key), r.dataType) }))
  const filled = rows.filter((r) => r.text)
  const hidden = rows.length - filled.length
  const shownRows = showEmpty ? rows : filled
  const groups = [...GROUP_ORDER, 'Other benefits'].map((g) => ({ g, rows: shownRows.filter((r) => r.group === g) })).filter((x) => x.rows.length)
  const det = d.details ?? {}
  const ages = d.adultMin != null ? (det.noMaxEntryAge ? `${d.adultMin} years and above` : `${d.adultMin}–${d.adultMax} years`) : null
  // Q168: travel sums are often in USD or EUR (the category's currency detail); ₹ ones read in lakhs
  const cur = det.currency && det.currency !== 'INR' ? det.currency : null
  const money = (n) => (cur ? `${cur} ${Number(n).toLocaleString('en-US')}` : lakhs(n))
  const si = Array.isArray(d.sumInsured?.options) && d.sumInsured.options.length ? d.sumInsured.options.map(money).join(' · ') : d.sumInsured?.min ? `${money(d.sumInsured.min)} – ${money(d.sumInsured.max)}` : null
  const facts = [
    ['UIN', d.uin], ['Launched', d.launchDate ? fmtDate(d.launchDate) : null], [p.form?.labels?.adultEntryAge ?? 'Entry age', ages],
    ['Children', d.coversChildren ? `${d.childMin ?? 0}–${d.childMax ?? 25} years` : null],
    [p.form?.labels?.sumInsured ?? 'Sum insured', si],
    ['Policy terms', Array.isArray(d.policyTerms) && d.policyTerms.length ? d.policyTerms.map((t) => `${t} yr`).join(', ') : null],
    ['Pricing', d.pricingMode === 'RATE_TABLE' ? 'Rate table' : 'Typed at quotation'], ['Grace period', d.gracePeriodDays != null ? `${d.gracePeriodDays} days` : null],
  ].filter(([, x]) => x)
  const formFields = (p.form?.fields || []).map((f) => ({ ...f, text: detailText(f, det[f.key]) })).filter((f) => f.text)
  const commission = comm.data?.commercials?.commissionPercent ?? comm.data?.commissionPercent
  const notes = comm.data?.commercials?.notes ?? comm.data?.notes
  return (
    <AppLayout active="products">
      <Header back="/products" breadcrumb={`CATALOGUE  /  PRODUCTS  /  ${p.publishedVersion?.data?.name?.toUpperCase() ?? ''}`} title={d.name ?? p.code} titleExtra={<StatusChip tone={p.status === 'ACTIVE' ? 'green' : 'amber'}>{label(p.status)}</StatusChip>}
        subtitle={`${p.insurer ?? ''} · ${p.type ?? ''} · ${p.kind === 'OWN' ? 'My product' : 'Verified by SkyUp'}`}
        actions={<>
          {p.kind === 'VERIFIED' && <HeadButton variant="white" icon="edit" onClick={() => setDlg('correction')}>Suggest a correction</HeadButton>}
          {p.kind === 'OWN' && me?.role === 'ADV' && <HeadButton variant="white" icon="edit" to={`/products/${id}/edit`}>Edit product</HeadButton>}
          <HeadButton icon="quote" to="/quotations/new">New quotation</HeadButton>
        </>} />
      {p.variants?.length > 1 && (
        <div className="mt-[13px] flex flex-wrap items-center gap-3">
          <SegTabs items={p.variants.map((x, i) => ({ key: i, label: x.name }))} value={variant} onChange={setVariant} />
          <SmallButton variant="outline" icon="compare" to={`/products/${p.id}/variants`}>Compare variants</SmallButton>
        </div>
      )}
      <div className="mt-6 flex flex-col items-start gap-6 lg:flex-row">
        <div className="flex w-full flex-col gap-5 lg:w-[756px]">
          <Panel className="flex flex-col gap-4">
            <PanelHead title="Features" subtitle={`${v ? `${v.name} · ` : ''}${filled.length} of ${rows.length} stated`}
              right={hidden > 0 && <SmallButton variant="outline" onClick={() => setShowEmpty(!showEmpty)}>{showEmpty ? 'Hide empty' : `Show ${hidden} not in the brochure`}</SmallButton>} />
            {groups.map(({ g, rows: gr }) => (
              <div key={g} className="flex flex-col gap-3">
                <p className="text-[12px] font-bold tracking-wide text-muted uppercase">{g}</p>
                {gr.map((r) => <FeatureRow key={r.key} name={r.name} printedName={r.x && typeof r.x === 'object' ? r.x.printedName : null} x={r.x} dataType={r.dataType} />)}
              </div>
            ))}
            {!rows.length && <p className="text-[13px] font-medium text-muted">No features recorded.</p>}
            {rows.length > 0 && !filled.length && !showEmpty && <p className="text-[13px] font-medium text-muted">No feature values yet.{p.kind === 'OWN' ? ' Edit the product to add them.' : ''}</p>}
          </Panel>
          {formFields.length > 0 && (
            <Panel className="flex flex-col gap-3">
              <PanelHead title={`${p.form?.label ?? 'Product'} details`} subtitle="Eligibility, cost sharing, discounts and policy terms" />
              {[...new Set(formFields.map((f) => f.section))].map((sec) => (
                <div key={sec} className="flex flex-col gap-2">
                  <p className="text-[12px] font-bold tracking-wide text-muted uppercase">{sec}</p>
                  {formFields.filter((f) => f.section === sec).map((f) => (
                    <div key={f.key} className="flex flex-col gap-0.5 border-t border-line pt-2 text-[13px] first:border-0 first:pt-0 sm:flex-row sm:gap-4">
                      <span className="shrink-0 font-semibold text-muted sm:w-[240px]">{f.label}</span>
                      <span className="flex-1 font-semibold text-ink">{f.text}</span>
                    </div>
                  ))}
                </div>
              ))}
            </Panel>
          )}
        </div>
        <div className="flex w-full flex-col gap-5 lg:w-[400px]">
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Product facts" />
            {facts.map(([k, x]) => <div key={k} className="flex justify-between gap-3 text-[13px]"><span className="shrink-0 font-medium text-muted">{k}</span><span className="text-right font-semibold text-ink">{x}</span></div>)}
            {d.brochureFileId && <SmallButton variant="outline" icon="folder" className="self-start" onClick={() => window.open(api.files.url(d.brochureFileId), '_blank')}>Brochure</SmallButton>}
          </Panel>
          {comm.data !== undefined && !comm.error && (
            <Panel className="flex flex-col gap-2">
              <PanelHead title="My commercials" subtitle="Private to you" right={<SmallButton variant="ghost" icon="edit" onClick={() => setDlg('commercials')}>{commission == null ? 'Add' : 'Edit'}</SmallButton>} />
              <p className="text-[13px] font-semibold text-ink">{commission == null ? <span className="font-medium text-muted">Commission not set yet</span> : `Commission: ${commission}%`}</p>
              {notes && <p className="text-[12px] font-medium text-muted">{notes}</p>}
            </Panel>
          )}
          <Panel className="flex flex-col gap-2">
            <PanelHead title="Pricing" subtitle={d.pricingMode === 'RATE_TABLE' ? 'Premiums worked out from your rate table' : 'Premiums typed in at quotation time'} />
            {d.pricingMode === 'RATE_TABLE'
              ? <SmallButton variant="outline" icon="list" to={`/products/${p.id}/prices`}>Price versions</SmallButton>
              : <p className="text-[12px] font-medium text-muted">No price table needed.{p.kind === 'OWN' ? <> <Link to={`/products/${p.id}/prices`} className="font-semibold text-blue">Use a rate table instead</Link></> : null}</p>}
          </Panel>
        </div>
      </div>
      {dlg === 'commercials' && <CommercialsDialog id={p.id} cur={comm.data?.commercials ?? comm.data ?? {}} onClose={() => setDlg(null)} />}
      {dlg === 'correction' && <CorrectionDialog id={p.id} onClose={() => setDlg(null)} />}
    </AppLayout>
  )
}

function CommercialsDialog({ id, cur, onClose }) {
  const [pct, setPct] = useState(cur.commissionPercent ?? '')
  const [notes, setNotes] = useState(cur.notes ?? '')
  const { act, busy, error, fieldErrors: fe } = useAct()
  const save = () => act(() => api.products.saveCommercials(id, { commissionPercent: pct === '' ? null : Number(pct), notes: notes || null }), { invalidates: ['product'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="My commercials" body="Only you see this." confirm="Save" busy={busy} error={error} onConfirm={save} onClose={onClose}>
      <Field label="Commission (%)" type="number" value={pct} onChange={setPct} error={fe.commissionPercent} />
      <Field label="Notes" type="textarea" value={notes} onChange={setNotes} />
    </ActionDialog>
  )
}

function CorrectionDialog({ id, onClose }) {
  const fields = useQuery(['product', id, 'correction-fields'], () => api.products.correctionFields(id))
  const opts = (fields.data || []).map((f) => ({ value: f.field ?? f.key, label: f.label ?? f.name ?? f.field ?? f.key }))
  const [f, setF] = useState({ field: '', proposedValue: '', reason: '' })
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }))
  const { act, busy, error, fieldErrors: fe } = useAct()
  const save = () => act(() => api.products.suggestCorrection(id, { field: f.field || opts[0]?.value, proposedValue: f.proposedValue, reason: f.reason }), { invalidates: ['product'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Suggest a correction" body="SkyUp checks it against the insurer's documents." confirm="Send to SkyUp" busy={busy} error={error} onConfirm={save} onClose={onClose}>
      <Field label="Field *" type="select" value={f.field || opts[0]?.value} onChange={set('field')} options={opts} />
      <Field label="Correct value *" value={f.proposedValue} onChange={set('proposedValue')} error={fe.proposedValue} />
      <Field label="Reason *" type="textarea" value={f.reason} onChange={set('reason')} error={fe.reason} />
    </ActionDialog>
  )
}

/* ═════════════ 07L · Quotations ═════════════ */
const Q_TABS = [['all', 'All'], ['DRAFT', 'Draft'], ['READY', 'Ready'], ['SHARED', 'Shared'], ['ACCEPTED', 'Accepted'], ['REJECTED', 'Rejected'], ['EXPIRED', 'Expired'], ['CANCELLED', 'Cancelled']]
const Q_TONE = { DRAFT: 'neutral', READY: 'sky', SHARED: 'violet', ACCEPTED: 'green', REJECTED: 'rose', EXPIRED: 'amber', CANCELLED: 'neutral' }

/** Chip colour for the stage after acceptance (proposal or policy status). */
const STAGE_TONE = { DRAFT: 'amber', SUBMITTED: 'blue', DECLINED: 'rose', AWAITING_ISSUANCE: 'amber', ISSUED: 'green', RENEWED: 'green', EXPIRED: 'rose', CANCELLED: 'rose' }

export function LiveQuotations() {
  const [tab, setTab] = useState('all')
  const [hq, clearQ] = useHeaderSearch()
  const search = useDebounced(hq.trim(), 300) // one request per pause in typing, not per key
  const [page, setPage] = useState(1)
  const [lastSearch, setLastSearch] = useState(search)
  if (lastSearch !== search) { setLastSearch(search); setPage(1) } // a new search starts at page 1
  const list = useQuery(['quotations', tab, search, page], () => api.quotations.list({ status: tab === 'all' ? undefined : tab, search: search || undefined, page, limit: 25 }))
  const meta = list.meta || {}
  const counts = meta.counts || {}
  const rows = (list.data || []).map((x) => ({ ...x, cname: x.customer?.name ?? '—' }))
  // Client change (Nov 2026): Revise from the list. The row's latest version is read first, so a stale list cannot revise an old one.
  const navigate = useNavigate()
  const { act, busy } = useAct()
  // The API's rules (lifecycle.service): Revise a SHARED, EXPIRED or REJECTED quotation (not once paid); a READY one
  // was never shared, so it is edited instead. An ACCEPTED one moves on to payment and the proposal.
  const REVISE = ['SHARED', 'EXPIRED', 'REJECTED']
  const revise = (e, r) => {
    e.preventDefault(); e.stopPropagation()
    act(async () => {
      const cur = (await api.quotations.get(r.id)).data
      return r.status === 'READY' ? api.quotations.edit(r.id, cur.version) : api.quotations.revise(r.id, cur.version)
    }, { invalidates: ['quotations', 'quotation'], onDone: (res) => navigate(`/quotations/${res?.data?.id ?? r.id}`) })
  }
  const columns = [
    { key: 'q', label: 'Quotation', width: 215, render: (r) => <IdCell initials={initials(r.cname)} bg={avatarClass(r.cname)} title={r.number ?? 'Draft'} sub={r.cname} /> },
    { key: 'product', label: 'Product', width: 175, render: (r) => <span className="truncate" title={[r.insurerName, r.productName].filter(Boolean).join(' · ')}>{[r.insurerName, r.productName].filter(Boolean).join(' · ') || '—'}</span> },
    { key: 'premium', label: 'Premium', width: 105, render: (r) => fmtMoney(r.premium) },
    { key: 'valid', label: 'Valid till', width: 80, render: (r) => (r.validUntil ? fmtDate(r.validUntil, { year: false }) : '—') },
    { key: 'updated', label: 'Updated', width: 80, render: (r) => fmtDate(r.updatedAt, { year: false }) },
    // An accepted quotation shows where it is now: its proposal, then its policy (Nov 2026). Hover says it was accepted.
    { key: 'status', label: 'Status', width: 130, render: (r) => (r.stage
      ? <span title={`Quotation accepted · ${r.stage.kind === 'POLICY' ? 'policy' : 'proposal'} ${r.stage.number ?? ''}`.trim()}><StatusChip tone={STAGE_TONE[r.stage.status] ?? 'green'}>{r.stage.label}</StatusChip></span>
      : <StatusChip tone={Q_TONE[r.status]}>{label(r.status)}</StatusChip>) },
    { key: 'revise', label: '', width: 105, render: (r) => (r.status === 'READY'
      ? <SmallButton variant="outline" icon="edit" disabled={busy} onClick={(e) => revise(e, r)}>Edit</SmallButton>
      : REVISE.includes(r.status) ? <SmallButton variant="outline" icon="refresh" disabled={busy} onClick={(e) => revise(e, r)}>Revise</SmallButton> : null) },
    { key: 'go', label: '', width: 30, className: 'justify-end', render: (_r, hot) => <RowChevron on={hot} /> },
  ] // 920 + 7 gaps of 20 + 48 padding = 1108, inside the 1180px table
  if (list.error && !list.data) return <ErrorPanel active="quotations" error={list.error} />
  return (
    <AppLayout active="quotations" responsive mobileTitle="Quotations">
      <Header breadcrumb={'SALES  /  QUOTATIONS'} title="Quotations" subtitle="Every quotation and its revisions. Share, accept, then take payment."
        actions={<><HeadButton variant="white" icon="compare" to="/comparisons" className="max-md:hidden">Comparisons</HeadButton><HeadButton icon="plus" to="/quotations/new">New quotation</HeadButton></>} />
      {/* Figma 07L stat cards */}
      <div data-rsp className="mt-[13px] flex gap-5 max-md:mt-3 max-md:grid max-md:grid-cols-2 max-md:gap-2.5">
        {[
          { icon: 'quote', label: 'All quotations', value: Object.values(counts).reduce((a, b) => a + b, 0), bg: '#eef1f5' },
          { icon: 'check', label: 'Accepted', value: counts.ACCEPTED ?? 0, bg: '#e7f4ee' },
          { icon: 'send', label: 'Shared', value: counts.SHARED ?? 0, bg: '#e8f0fd' },
          { icon: 'clock', label: 'Ready', value: counts.READY ?? 0, bg: '#f0ecfb' },
        ].map((s) => (
          <div key={s.label} className="flex h-[117px] w-[280px] flex-col gap-1.5 rounded-[24px] p-5 max-md:h-auto max-md:w-full max-md:gap-1 max-md:rounded-[20px] max-md:p-3.5" style={{ background: s.bg }}>
            <div className="flex items-center gap-2.5 max-md:gap-2"><span className="flex size-9 items-center justify-center rounded-full bg-white/70 text-ink max-md:size-8"><Icon name={s.icon} size={18} /></span><p className="text-[13px] font-semibold whitespace-nowrap text-ink-2 max-md:text-[11px] max-md:whitespace-normal">{s.label}</p></div>
            <p className="text-[28px] font-bold tracking-[-0.6px] text-ink max-md:text-[22px] max-md:tracking-[-0.4px]">{s.value}</p>
          </div>
        ))}
      </div>
      <SegTabs className="mt-[13px]" items={Q_TABS.map(([key, l]) => ({ key, label: l, count: key === 'all' ? Object.values(counts).reduce((a, b) => a + b, 0) : counts[key] ?? 0 }))} value={tab} onChange={(k) => { setTab(k); setPage(1) }} />
      <DataTable className="mt-7 w-[1180px] max-md:hidden" columns={columns} rows={rows} rowTo={(r) => `/quotations/${r.id}`}
        empty={list.loading ? 'Loading…' : hq.trim() ? `No quotations match “${hq.trim()}”.` : 'No quotations here yet.'} onClear={hq.trim() ? clearQ : undefined} />
      {(meta.pages ?? 1) > 1 && (
        <div className="mt-4 flex w-[1180px] items-center justify-end gap-2 max-md:hidden text-[13px] font-medium text-muted">
          Page {page} of {meta.pages}
          <SmallButton variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</SmallButton>
          <SmallButton variant="outline" disabled={page >= meta.pages} onClick={() => setPage((p) => p + 1)}>Next</SmallButton>
        </div>
      )}
      {/* Mobile card list */}
      <div className="mt-3 flex flex-col gap-2 md:hidden">
        {rows.map((r) => (
          <Link key={r.id} to={`/quotations/${r.id}`} className="flex items-center gap-3 rounded-[16px] border border-line bg-white p-3">
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white ${avatarClass(r.cname)}`}>{initials(r.cname)}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="truncate text-[14px] font-bold text-ink">{r.number ?? 'Draft'}</p>
              <p className="truncate text-[12px] font-medium text-muted">{r.cname}{r.insurerName ? ` \u00b7 ${r.insurerName}` : ''}</p>
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold text-ink">{fmtMoney(r.premium)}</span>
                {r.stage ? <StatusChip tone={STAGE_TONE[r.stage.status] ?? 'green'}>{r.stage.label}</StatusChip> : <StatusChip tone={Q_TONE[r.status]}>{label(r.status)}</StatusChip>}
                {(r.status === 'READY' || REVISE.includes(r.status)) && <button type="button" disabled={busy} onClick={(e) => revise(e, r)} className="ml-auto rounded-[12px] border border-line px-2.5 py-1 text-[11px] font-semibold text-ink">{r.status === 'READY' ? 'Edit' : 'Revise'}</button>}
              </div>
            </div>
            <RowChevron />
          </Link>
        ))}
        {list.loading && !rows.length && <p className="px-4 py-5 text-[13px] font-medium text-muted">Loading\u2026</p>}
        {!list.loading && rows.length === 0 && <p className="px-4 py-4 text-center text-[13px] font-medium text-muted">{hq.trim() ? 'No matches.' : 'No quotations yet.'}</p>}
      </div>
    </AppLayout>
  )
}

/* ═════════════ Quotation detail ═════════════ */
const REJECT = ['Premium too high', 'Chose another insurer', 'Not interested now', 'Other']
const PAY_MODES = ['UPI', 'Net banking', 'Card', 'Cheque', 'Cash', 'Paid on insurer portal']

export function LiveQuotationDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { flags } = useAuth()
  const q = useQuery(['quotation', id], () => api.quotations.get(id))
  const rev = q.data?.revisions?.at(-1)
  const snap = useQuery(['quotation', id, 'rev', rev?.revision], () => api.quotations.revision(id, rev.revision), { enabled: !!rev })
  const pays = useQuery(['quotation', id, 'payments'], () => api.quotations.payments(id), { enabled: !!rev })
  const [pay, setPay] = useState(null)
  const [dlg, setDlg] = useState(null)
  const { act, busy } = useAct()
  if (q.error) return <ErrorPanel active="quotations" error={q.error} back="/quotations" />
  if (!q.data) return <LoadingPanel active="quotations" />
  const x = q.data
  const s = snap.data || {}
  const b = s.breakdown || {}
  const inv = ['quotation', 'quotations', 'dashboard']
  const run = (fn, extra = {}) => act(fn, { invalidates: inv, ...extra })
  const paid = (pays.data || []).find((p) => p.status === 'PAID')
  // Same rules as the API (P-29 outcome, P-31 link, P-32 payment): accept/reject only once SHARED; a payment can be
  // recorded on SHARED (it accepts the quotation), ACCEPTED or EXPIRED; a link from READY on.
  const canAccept = x.status === 'SHARED' && !(flags?.quotation_accept_requires_payment && !paid)
  const canPay = ['SHARED', 'ACCEPTED', 'EXPIRED'].includes(x.status) && !paid
  const canLink = ['READY', 'SHARED', 'ACCEPTED'].includes(x.status) && !paid
  return (
    <AppLayout active="quotations" responsive mobileTitle="Quotation">
      <Header back="/quotations" breadcrumb={`SALES  /  QUOTATIONS  /  ${x.number ?? 'DRAFT'}`} title={`${x.number ?? 'Draft quotation'}${rev ? ` R${rev.revision}` : ''}`}
        titleExtra={<StatusChip tone={Q_TONE[x.status]}>{label(x.status)}</StatusChip>} subtitle={[s.customer?.name, s.insurer?.name, s.product?.name].filter(Boolean).join(' · ') || 'Not generated yet'}
        actions={<>
          {x.status === 'DRAFT' && <HeadButton icon="arrow" to={`/quotations/${x.id}/edit`}>Continue</HeadButton>}
          {['READY', 'SHARED'].includes(x.status) && <HeadButton variant="white" icon="send" onClick={() => setDlg('share')}>Share</HeadButton>}
          {canAccept && <HeadButton icon="check" onClick={() => run(() => api.quotations.accept(x.id, x.version))}>Mark accepted</HeadButton>}
          {canPay && <HeadButton icon="card" onClick={() => setDlg('pay')}>Record payment</HeadButton>}
          {x.status === 'ACCEPTED' && paid && <HeadButton icon="arrow" onClick={() => act(() => api.proposals.create({ quotationId: x.id }), { invalidates: ['proposals'], onDone: (r) => r?.data?.id && navigate(`/proposals/${r.data.id}/edit`) })}>Start proposal</HeadButton>}
        </>} />
      <div className="mt-4 flex flex-col gap-4 md:mt-[37px] md:flex-row md:items-start md:gap-5">
        <div className="flex min-w-0 flex-col gap-4 md:w-[760px] md:shrink-0 md:gap-5">
          {/* Quotation KV card - Figma 08 */}
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Quotation" subtitle="Everything printed on the PDF" right={rev?.pdfFileId && <SmallButton variant="ghost" icon="folder" onClick={() => window.open(api.files.url(rev.pdfFileId), '_blank')}>PDF</SmallButton>} />
            <div className="flex flex-wrap gap-x-5 gap-y-[18px]">
              {[['Customer', s.customer?.name], ['Insurer', s.insurer?.name], ['Product', s.product?.name], ['Variant', s.variant?.name], ['Sum insured', s.sumInsured ? fmtMoney(s.sumInsured) : null], ['Policy term', s.policyTerm ? `${s.policyTerm} year${s.policyTerm > 1 ? 's' : ''}` : null], ['Start date', s.startDate], ['People', (s.people || []).map((m) => m.name).join(', ')]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="flex w-full flex-col gap-0.5 md:w-[220px]"><p className="text-[12px] font-medium text-muted">{k}</p><p className="text-[14px] font-bold text-ink">{v}</p></div>
              ))}
            </div>
          </Panel>
          {/* Premium ledger card */}
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Premium" subtitle={s.calculationDate ? `Calculated ${s.calculationDate}` : ''} right={<p className="text-[18px] font-bold text-ink md:text-[24px]">{fmtMoney(b.final ?? rev?.final, { decimals: 2 })}</p>} />
            {b.final != null && <Breakdown b={b} />}
            {!rev && <p className="text-[13px] font-medium text-muted">This quotation has not been generated yet.</p>}
          </Panel>
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Insured people" />
            {(s.people || []).map((m, i) => (
              <div key={i} className="flex items-center gap-3"><RingAvatar initials={initials(m.name)} bg={avatarClass(m.name)} size={36} text={11} /><p className="text-[13px] font-semibold text-ink">{m.name}{m.relationship ? ` · ${m.relationship}` : ''}{m.age != null ? ` · ${m.age}` : ''}</p></div>
            ))}
          </Panel>
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Revisions" />
            {(x.revisions || []).slice().reverse().map((r) => (
              <div key={r.revision} className="flex flex-wrap items-center gap-2 text-[12px] md:flex-nowrap md:gap-3 md:text-[13px]">
                <span className="w-8 shrink-0 font-bold text-ink md:w-10">R{r.revision}</span>
                <span className="min-w-0 flex-1 basis-[calc(100%-40px)] font-medium text-muted md:basis-0">{fmtDateTime(r.generatedAt)}{r.sharedAt ? ` · shared ${fmtDate(r.sharedAt, { year: false })}` : ''}{r.viewed ? ` · viewed ${r.viewed}×` : ''}</span>
                <span className="font-semibold text-ink">{fmtMoney(r.final, { decimals: 2 })}</span>
                <StatusChip tone={Q_TONE[r.status] ?? 'neutral'}>{label(r.status)}</StatusChip>
                {r.pdfFileId && <SmallButton variant="ghost" icon="folder" onClick={() => window.open(api.files.url(r.pdfFileId), '_blank')}>PDF</SmallButton>}
              </div>
            ))}
          </Panel>
          {/* Activity timeline - Figma 08 */}
          <Panel className="flex flex-col gap-3.5">
            <p className="text-[17px] font-bold text-ink">Activity</p>
            {[...(paid ? [{ icon: 'card', title: `Payment recorded`, meta: `${fmtDate(paid.paymentDate ?? paid.createdAt, { year: false })} · ${fmtMoney(paid.amount ?? paid.portalAmount)}`, bg: '#e7f4ee' }] : []),
              ...(x.sharedAt ? [{ icon: 'send', title: 'Shared with customer', meta: fmtDateTime(x.sharedAt), bg: '#e8f0fd' }] : []),
              ...(rev?.generatedAt ? [{ icon: 'sparkle', title: `Generated R${rev.revision}`, meta: fmtDateTime(rev.generatedAt), bg: '#f0ecfb' }] : []),
              { icon: 'quote', title: 'Quotation created', meta: fmtDateTime(x.createdAt), bg: '#eef1f5' },
            ].map((a, i) => (
              <div key={i} className="flex items-center gap-3.5">
                <span className="flex size-[38px] shrink-0 items-center justify-center rounded-full text-ink" style={{ background: a.bg }}><Icon name={a.icon} size={17} /></span>
                <div className="flex flex-col gap-0.5"><p className="text-[13px] font-semibold text-ink">{a.title}</p><p className="text-[12px] font-medium text-muted">{a.meta}</p></div>
              </div>
            ))}
          </Panel>
        </div>
        <div className="flex w-full flex-col gap-4 md:w-[400px] md:gap-5">
          {s.customer && (
            <Panel className="flex flex-col gap-3">
              <PanelHead title="Customer" />
              <Link to={`/customers/${s.customer.id}`} className="flex items-center gap-3 rounded-[16px] bg-panel p-3"><RingAvatar initials={initials(s.customer.name)} bg={avatarClass(s.customer.name)} size={40} /><div className="flex-1"><p className="text-[14px] font-bold text-ink">{s.customer.name}</p><p className="text-[12px] text-muted">{s.customer.number}</p></div><Icon name="chev-right" size={16} className="text-muted" /></Link>
            </Panel>
          )}
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Payments" />
            {(pays.data || []).map((p) => (
              <div key={p.id} className="flex items-center justify-between text-[13px]"><span className="font-medium text-muted">{p.mode ?? p.method ?? 'Payment'} · {fmtDate(p.paymentDate ?? p.createdAt, { year: false })}</span><span className="flex items-center gap-2 font-semibold text-ink">{fmtMoney(p.amount ?? p.portalAmount, { decimals: 2 })}<StatusChip tone={p.status === 'PAID' ? 'green' : p.status === 'FAILED' || p.status === 'REVERSED' ? 'rose' : 'amber'}>{label(p.status)}</StatusChip></span><PaymentActions payment={p} onOpen={setPay} /></div>
            ))}
            {!pays.data?.length && <p className="text-[13px] font-medium text-muted">No payments yet.</p>}
            {x.status === 'READY' && <p className="text-[13px] font-medium text-muted">Share the quotation first. Then you can record the customer’s answer and the payment.</p>}
            {canLink && <SmallButton variant="outline" icon="link" className="self-start" onClick={() => setDlg('link')}>Add payment link</SmallButton>}
          </Panel>
          <Panel className="flex flex-wrap gap-2">
            {['SHARED', 'EXPIRED', 'REJECTED'].includes(x.status) && <SmallButton variant="outline" icon="refresh" disabled={busy} onClick={() => run(() => api.quotations.revise(x.id, x.version))}>Revise</SmallButton>}
            {x.status === 'READY' && <SmallButton variant="outline" icon="edit" disabled={busy} onClick={() => run(() => api.quotations.edit(x.id, x.version))}>Edit</SmallButton>}
            {x.status === 'SHARED' && <SmallButton variant="danger" onClick={() => setDlg('reject')}>Mark rejected</SmallButton>}
            {!['CANCELLED', 'REJECTED', 'EXPIRED', 'DRAFT'].includes(x.status) && <SmallButton variant="danger" onClick={() => setDlg('cancel')}>Cancel</SmallButton>}
            {x.status === 'DRAFT' && <SmallButton variant="danger" disabled={busy} onClick={() => run(() => api.quotations.deleteDraft(x.id), { onDone: () => navigate('/quotations') })}>Delete draft</SmallButton>}
          </Panel>
        </div>
      </div>
      {dlg === 'share' && <ShareDialog x={x} onClose={() => setDlg(null)} />}
      {dlg === 'reject' && <RejectDialog x={x} onClose={() => setDlg(null)} />}
      {dlg === 'cancel' && <CancelQuoteDialog x={x} onClose={() => setDlg(null)} />}
      {dlg === 'pay' && <PaymentDialog x={x} premium={b.final ?? rev?.final} onClose={() => setDlg(null)} />}
      {pay && <PaymentStateDialog kind={pay.kind} payment={pay.payment} onClose={() => setPay(null)} />}
      {dlg === 'link' && <LinkDialog x={x} premium={b.final ?? rev?.final} onClose={() => setDlg(null)} />}
    </AppLayout>
  )
}

function ShareDialog({ x, onClose }) {
  const [channel, setChannel] = useState('WHATSAPP')
  const { act, busy, error } = useAct()
  const { toast } = useToast()
  // Open a blank window INSIDE the click handler (before any await) so browsers don't block it as a popup.
  // After the API responds, navigate that window to the target URL.
  const save = async () => {
    const popup = (channel === 'WHATSAPP' || channel === 'DOWNLOAD') ? window.open('about:blank', '_blank') : null
    const r = await act(() => api.quotations.share(x.id, channel), { invalidates: ['quotation', 'quotations'], quiet: true })
    const d = r?.data ?? {}
    if (channel === 'WHATSAPP' && d.whatsappUrl) { if (popup) popup.location.href = d.whatsappUrl; else window.open(d.whatsappUrl, '_blank') }
    else if (channel === 'DOWNLOAD' && d.pdfFileId) { if (popup) popup.location.href = api.files.url(d.pdfFileId); else window.open(api.files.url(d.pdfFileId), '_blank') }
    else if (channel === 'LINK' && d.link) {
      try { await navigator.clipboard.writeText(d.link); toast('Link copied. Paste it in a message to the customer.') } catch { window.prompt('Copy this link for the customer:', d.link) }
    }
    else if (channel === 'EMAIL') { /* email is queued server-side, toast comes from act() */ }
    if (popup && !d.whatsappUrl && !d.pdfFileId) popup.close()
    if (r) onClose()
  }
  return (
    <ActionDialog title="Share quotation" icon="send" confirm="Share" busy={busy} error={error} onConfirm={save} onClose={onClose}>
      <Field label="Share by" type="select" value={channel} onChange={setChannel} options={[{ value: 'WHATSAPP', label: 'WhatsApp' }, { value: 'EMAIL', label: 'Email' }, { value: 'LINK', label: 'Copy link' }, { value: 'DOWNLOAD', label: 'Download PDF' }]} />
      {['PRF-03', 'PRF-13'].includes(error?.messageId) && (
        <Link to="/settings" className="self-start rounded-[12px] border border-line bg-white px-3 py-1.5 text-[13px] font-semibold text-ink hover:bg-panel-2">Open My profile</Link>
      )}
    </ActionDialog>
  )
}
function RejectDialog({ x, onClose }) {
  const [reason, setReason] = useState(REJECT[0])
  const [note, setNote] = useState('')
  const { act, busy, error, fieldErrors: fe } = useAct()
  const save = () => act(() => api.quotations.reject(x.id, { version: x.version, reason, note: note || null }), { invalidates: ['quotation', 'quotations'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Mark rejected" icon="x" tone="danger" confirm="Mark rejected" busy={busy} error={error} onConfirm={save} onClose={onClose}>
      <Field label="Reason *" type="select" value={reason} onChange={setReason} options={REJECT} />
      <Field label={reason === 'Other' ? 'Note *' : 'Note'} type="textarea" value={note} onChange={setNote} error={fe.note} />
    </ActionDialog>
  )
}
function CancelQuoteDialog({ x, onClose }) {
  const [reason, setReason] = useState('')
  const { act, busy, error } = useAct()
  const save = () => act(() => api.quotations.cancel(x.id, { version: x.version, reason: reason || null }), { invalidates: ['quotation', 'quotations'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Cancel this quotation?" icon="x" tone="danger" confirm="Cancel quotation" busy={busy} error={error} onConfirm={save} onClose={onClose}>
      <Field label="Reason" value={reason} onChange={setReason} />
    </ActionDialog>
  )
}
function PaymentDialog({ x, premium, onClose }) {
  const [f, setF] = useState({ mode: PAY_MODES[0], amount: premium ?? '', paymentDate: '', reference: '', chequeNo: '', bank: '', chequeDate: '', declaration: false })
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }))
  const { act, busy, error, fieldErrors: fe } = useAct()
  const save = () => act(() => api.quotations.recordPayment(x.id, {
    mode: f.mode, amount: Number(f.amount), paymentDate: dmy(f.paymentDate), reference: f.reference || null,
    cheque: f.mode === 'Cheque' ? { number: f.chequeNo, bank: f.bank, date: dmy(f.chequeDate) } : null, declaration: f.declaration,
  }), { invalidates: ['quotation', 'quotations'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Record payment" body="Record the premium the customer paid to the insurer." icon="card" confirm="Record payment" busy={busy} error={error} onConfirm={save} onClose={onClose} width={600}>
      <div className="flex gap-3">
        <Field label="Mode *" type="select" value={f.mode} onChange={set('mode')} options={PAY_MODES} />
        <Field label="Amount (₹) *" type="number" value={f.amount} onChange={set('amount')} error={fe.amount} />
        <Field label="Paid on *" type="date" value={f.paymentDate} onChange={set('paymentDate')} error={fe.paymentDate} />
      </div>
      {f.mode === 'Cheque' ? (
        <div className="flex gap-3">
          <Field label="Cheque no. *" value={f.chequeNo} onChange={set('chequeNo')} error={fe['cheque.number']} />
          <Field label="Bank *" value={f.bank} onChange={set('bank')} />
          <Field label="Cheque date *" type="date" value={f.chequeDate} onChange={set('chequeDate')} />
        </div>
      ) : <Field label="Reference / UTR" value={f.reference} onChange={set('reference')} error={fe.reference} />}
      <Field type="checkbox" label="I confirm the customer paid this amount to the insurer." value={f.declaration} onChange={set('declaration')} />
    </ActionDialog>
  )
}
function LinkDialog({ x, premium, onClose }) {
  const [f, setF] = useState({ method: 'Insurer payment link', link: '', portalAmount: premium ?? '', note: '' })
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }))
  const { act, busy, error, fieldErrors: fe } = useAct()
  const save = () => act(() => api.quotations.paymentLink(x.id, { method: f.method, link: f.link || null, portalAmount: Number(f.portalAmount), note: f.note || null }), { invalidates: ['quotation'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Add payment link" icon="link" confirm="Save" busy={busy} error={error} onConfirm={save} onClose={onClose}>
      <Field label="How will the customer pay? *" type="select" value={f.method} onChange={set('method')} options={['Insurer payment link', 'Paid at insurer branch or by cheque', 'Other insurer channel']} />
      {f.method === 'Insurer payment link' && <Field label="Link" value={f.link} onChange={set('link')} error={fe.link} placeholder="https://" />}
      <Field label="Amount on the insurer portal (₹) *" type="number" value={f.portalAmount} onChange={set('portalAmount')} error={fe.portalAmount} />
      <Field label="Note" value={f.note} onChange={set('note')} />
    </ActionDialog>
  )
}

/* ═════════════ Proposals ═════════════ */
const PR_TABS = [['all', 'All'], ['DRAFT', 'Draft'], ['SUBMITTED', 'Submitted'], ['DECLINED', 'Declined']]
const PR_TONE = { DRAFT: 'neutral', SUBMITTED: 'violet', DECLINED: 'rose', ISSUED: 'green', CANCELLED: 'neutral' }

export function LiveProposals() {
  const [tab, setTab] = useState('all')
  const [q, clearQ] = useHeaderSearch()
  const list = useQuery('proposals', () => api.proposals.list())
  const all = list.data || []
  const rows = all.filter((p) => (tab === 'all' || p.status === tab) && matchesQuery(q, p.number, p.customer?.name, p.productName, p.insurer, p.quotationNumber))
  const columns = [
    { key: 'p', label: 'Proposal', width: 250, render: (r) => <IdCell initials={initials(r.customer?.name)} bg={avatarClass(r.customer?.name)} title={r.number ?? 'Draft'} sub={r.customer?.name ?? '—'} /> },
    { key: 'product', label: 'Product', width: 260, render: (r) => <span className="truncate">{[r.insurer, r.productName].filter(Boolean).join(' · ')}</span> },
    { key: 'premium', label: 'Premium', width: 120, render: (r) => fmtMoney(r.premium) },
    { key: 'qt', label: 'Quotation', width: 170, render: (r) => `${r.quotationNumber ?? '—'} R${r.revision}` },
    { key: 'sub', label: 'Submitted', width: 110, render: (r) => (r.submittedAt ? fmtDate(r.submittedAt, { year: false }) : '—') },
    { key: 'status', label: 'Status', width: 110, render: (r) => <StatusChip tone={PR_TONE[r.status]}>{label(r.status)}</StatusChip> },
    { key: 'go', label: '', width: 40, className: 'justify-end', render: (_r, hot) => <RowChevron on={hot} /> },
  ]
  if (list.error && !list.data) return <ErrorPanel active="proposals" error={list.error} />
  return (
    <AppLayout active="proposals">
      <Header breadcrumb={'SALES  /  PROPOSALS'} title="Proposals" subtitle="Started from a paid quotation. Submit to the insurer, then record the policy." />
      <SegTabs className="mt-[13px]" items={PR_TABS.map(([key, l]) => ({ key, label: l, count: key === 'all' ? all.length : all.filter((p) => p.status === key).length }))} value={tab} onChange={setTab} />
      <DataTable className="mt-7 w-[1180px]" columns={columns} rows={rows} rowTo={(r) => `/proposals/${r.id}`}
        empty={list.loading ? 'Loading…' : q.trim() ? `No proposals match “${q.trim()}”.` : 'No proposals yet.'} onClear={q.trim() ? clearQ : undefined} />
    </AppLayout>
  )
}

export function LiveProposalDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const q = useQuery(['proposal', id], () => api.proposals.get(id))
  const [dlg, setDlg] = useState(null)
  const { act, busy } = useAct()
  if (q.error) return <ErrorPanel active="proposals" error={q.error} back="/proposals" />
  if (!q.data) return <LoadingPanel active="proposals" />
  const p = q.data
  return (
    <AppLayout active="proposals">
      <Header back="/proposals" breadcrumb={`SALES  /  PROPOSALS  /  ${p.number ?? 'DRAFT'}`} title={p.number ?? 'Draft proposal'} titleExtra={<StatusChip tone={PR_TONE[p.status]}>{label(p.status)}</StatusChip>}
        subtitle={`From quotation R${p.revision}`}
        actions={<>
          {p.status === 'DRAFT' && <HeadButton variant="white" icon="edit" to={`/proposals/${p.id}/edit`}>Members and declarations</HeadButton>}
          {p.status === 'DRAFT' && <HeadButton variant="white" icon="x" onClick={() => setDlg('cancel')}>Cancel proposal</HeadButton>}
          {p.status === 'DRAFT' && <HeadButton icon="send" onClick={() => act(() => api.proposals.submit(p.id, { version: p.version }), { invalidates: ['proposal', 'proposals', 'policies'] })} disabled={busy}>Submit to insurer</HeadButton>}
          {p.policyId && <HeadButton icon="shield" to={`/policies/${p.policyId}`}>Open policy</HeadButton>}
        </>} />
      {p.warning && <div className="mt-4 w-[756px]"><ErrorNote error={p.warning} /></div>}
      <div className="mt-6 flex items-start gap-6">
        <div className="flex w-[756px] flex-col gap-5">
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Members" subtitle={`${(p.members || []).length} insured`} />
            {(p.members || []).map((m, i) => <p key={i} className="text-[13px] font-semibold text-ink">{m.name}{m.relationship ? ` · ${m.relationship}` : ''}{m.heightCm ? ` · ${m.heightCm} cm` : ''}{m.weightKg ? ` · ${m.weightKg} kg` : ''}</p>)}
          </Panel>
          <Panel className="flex flex-col gap-3">
            <PanelHead title="Declarations" />
            {(p.declarations || []).map((d, i) => (
              <div key={i} className="flex flex-col gap-1"><p className="text-[13px] font-bold text-ink">{d.member ?? d.name ?? d.person ?? `Person ${i + 1}`}</p>
                {Object.entries(d.answers || {}).map(([k, a]) => <p key={k} className="text-[12px] font-medium text-muted">{k}: {a?.answer ? `Yes${a.condition ? ` — ${a.condition}` : ''}` : 'No'}</p>)}
              </div>
            ))}
          </Panel>
          <Panel className="flex flex-col gap-2">
            <PanelHead title="Nominees" />
            {(p.nominees || []).map((n, i) => <p key={i} className="text-[13px] font-semibold text-ink">{n.name} · {n.relationship} · {n.share}%</p>)}
            {!p.nominees?.length && <p className="text-[13px] font-medium text-muted">None yet.</p>}
          </Panel>
        </div>
        <div className="flex w-[400px] flex-col gap-5">
          <Panel className="flex flex-col gap-2">
            <PanelHead title="Quotation" />
            <SmallButton variant="outline" icon="quote" className="self-start" to={`/quotations/${p.quotationId}`}>Open quotation</SmallButton>
          </Panel>
          {p.status === 'SUBMITTED' && (
            <Panel className="flex flex-col gap-2">
              <PanelHead title="Insurer decision" subtitle={`Submitted ${fmtDate(p.submittedAt)}`} />
              {p.policyId && <SmallButton variant="navy" icon="check" className="self-start" onClick={() => navigate(`/policies/${p.policyId}/issue`)}>Record issued policy</SmallButton>}
              <SmallButton variant="danger" className="self-start" onClick={() => setDlg('decline')}>Insurer declined</SmallButton>
            </Panel>
          )}
          {p.declineReason && <Panel><PanelHead title="Declined" subtitle={p.declineReason} /></Panel>}
        </div>
      </div>
      {dlg === 'decline' && <DeclineDialog p={p} onClose={() => setDlg(null)} />}
      {dlg === 'cancel' && <CancelProposalDialog p={p} onClose={() => setDlg(null)} onDone={() => navigate('/proposals')} />}
    </AppLayout>
  )
}
function DeclineDialog({ p, onClose }) {
  const [reason, setReason] = useState('')
  const { act, busy, error, fieldErrors: fe } = useAct()
  const save = () => act(() => api.proposals.decline(p.id, { version: p.version, reason }), { invalidates: ['proposal', 'proposals', 'policies'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Insurer declined the proposal" icon="x" tone="danger" confirm="Record decline" busy={busy} error={error} disabled={!reason.trim()} onConfirm={save} onClose={onClose}>
      <Field label="Reason given by the insurer *" value={reason} onChange={setReason} error={fe.reason} />
    </ActionDialog>
  )
}