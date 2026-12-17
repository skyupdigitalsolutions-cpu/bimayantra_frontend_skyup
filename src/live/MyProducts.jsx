// AP1–AP7, OC1 · Add my product · PV1–PV2 · My price versions · 10b · Compare variants — on the live API.
//   /products/new            GET /my-products/types, /types/:id/template, /insurers · POST /my-products/types|insurers
//                            brochure: POST /files → POST /my-products/brochure-reading → GET (poll) → PUT decisions /
//                            accept-high → POST result (prefills the form) · POST /my-products
//   /products/:id/prices     GET /products/:id/prices, /prices/template · POST /prices/check, /prices, /prices/:pid/cancel
//   /products/:id/variants   GET /products/:id (variants with their own feature values)
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import Icon from '../components/Icon'
import { cx } from '../components/ui'
import { Header, HeadButton, Panel, PanelHead, SmallButton, StatusChip } from '../screens/catalogue/_parts'
import { api, useQuery } from '../api'
import { fmtDate, fmtMoney } from '../api/format'
import { ActionDialog, Field, ErrorNote, useAct, label, dmy, isoDay, inputCls } from './kit'
import { LoadingPanel, ErrorPanel } from './common'
import { Stepper as FlowStepper, StepCard, StepFooter, PreviewCard, Btn, Chip, Note, TextInput, Field as FlowField } from '../screens/flow-add-product/_parts'
import { Dropdown } from '../components/pickers'
import { useToast } from '../components/LiveToast'
import ProductDetailsForm, { categoryKey, detailsBody, detailsFromData, missingRequired } from './ProductDetailsForm'

// Tile look for a category (Figma AP1): icon + pastel background, picked from the category's name.
const catLook = (name = '') => {
  const n = name.toLowerCase()
  if (n.includes('health')) return { icon: 'heart', bg: 'bg-[#fde8ec]' }
  if (n.includes('motor') || n.includes('car') || n.includes('wheeler') || n.includes('vehicle')) return { icon: 'car', bg: 'bg-[#d9eafd]' }
  if (n.includes('term')) return { icon: 'umbrella', bg: 'bg-[#fde8c9]' }
  if (n.includes('life')) return { icon: 'users', bg: 'bg-[#e9e3fc]' }
  if (n.includes('travel')) return { icon: 'plane', bg: 'bg-[#d4f1e7]' }
  if (n.includes('home') || n.includes('property') || n.includes('fire')) return { icon: 'shield', bg: 'bg-[#e3f3f7]' }
  if (n.includes('accident')) return { icon: 'alert', bg: 'bg-[#fbebec]' }
  return { icon: 'box', bg: 'bg-[#eef1f5]' }
}
// Template data types (backend types.model DATA_TYPES) that hold a number: typed as text, sent as a number when it is one.
const NUMERIC_TYPES = new Set(['Number', 'Amount in ₹', 'Percentage', 'Days', 'Months', 'Years'])
const UNIT_HINT = { 'Amount in ₹': '₹', Percentage: '%', Days: 'days', Months: 'months', Years: 'years' }
function toFeatureValue(f, dataType) {
  if (f.notStated || !NUMERIC_TYPES.has(dataType) || typeof f.value !== 'string') return f
  const n = Number(f.value.replace(/[₹,%\s]/g, ''))
  return Number.isFinite(n) && f.value.trim() !== '' ? { ...f, value: n } : f
}
// Q163: how the brochure offers a feature: in the base plan, as an optional cover for extra premium, or not at all.
export const COVER_OPTIONS = [['', 'Cover: not said'], ['BUILT_IN', 'In base plan'], ['ADD_ON', 'Optional (extra cost)'], ['NOT_COVERED', 'Not covered']]
export const COVER_TAG = { BUILT_IN: 'In base plan', ADD_ON: 'Optional cover', NOT_COVERED: 'Not covered' }
/** A template feature counts as filled with a value, "Not stated", or only how it is offered (e.g. Not covered). */
const filledFeature = (f) => !!f && (f.notStated || (f.value !== '' && f.value != null) || !!f.cover)
/** Text inputs show a saved Yes/No (from before a feature became Text) as words. */
const textValue = (v) => (v === true ? 'Yes' : v === false ? 'No' : v ?? '')
const nums = (v) => String(v ?? '').split(',').map((x) => Number(x.trim().replace(/[₹,\s]/g, ''))).filter((n) => n > 0)

/* ═════════════ Edit my product (client change, Nov 2026): the same steps, opened on the product's values ═════════════ */
export function LiveEditProduct() {
  const { id } = useParams()
  return <LiveAddProduct editId={id} />
}

/* ═════════════ AP1–AP7 · Add my product ═════════════ */
export function LiveAddProduct({ editId = null }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const [step, setStep] = useState(editId ? 3 : 0)
  // Edit: the category and company stay as they are (PUT /my-products/:id changes the values, variants and features).
  const editing = useQuery(['product', editId], () => api.products.get(editId), { enabled: !!editId })
  const [loaded, setLoaded] = useState(!editId)
  const [initialVariants, setInitialVariants] = useState(null)
  const types = useQuery('my-products:types', () => api.myProducts.types())
  const [typeId, setTypeId] = useState('')
  const tpl = useQuery(['my-products:template', typeId], () => api.myProducts.typeTemplate(typeId), { enabled: !!typeId })
  // Step 2 lists only companies that sell the category chosen in step 1 (life insurers for Term Life, general for Home…)
  const insurers = useQuery(['my-products:insurers', typeId], () => api.myProducts.insurers(typeId ? { typeId } : undefined), { enabled: !!typeId })
  const [insurerId, setInsurerId] = useState('')
  const [code, setCode] = useState('')
  const [d, setD] = useState({ name: '', uin: '', launchDate: '', adultMin: 18, adultMax: 65, coversChildren: false, childMin: '', childMax: '', siOptions: '', siMin: '', siMax: '', policyTerms: '1', pricingMode: 'MANUAL_ENTRY', taxPercent: 18, gracePeriodDays: 30, nomineeRequired: true, brochureFileId: null, sourceLink: '' })
  const set = (k) => (v) => { clearErr(k); setD((s) => ({ ...s, [k]: v })) }
  const [features, setFeatures] = useState({}) // key → { value, notStated }
  const [details, setDetails] = useState({}) // the category's own product details (Home: covers, perils…)
  const [variants, setVariants] = useState([{ name: 'Standard', coverType: 'INDIVIDUAL', sumInsuredMin: '', sumInsuredMax: '' }])
  const [ocrJobId, setOcrJobId] = useState(null)
  const [newCat, setNewCat] = useState('')
  const [newCo, setNewCo] = useState('')
  const { act, busy, error, fieldErrors: feApi } = useAct()
  // Problems found when Next is pressed (Nov 2026: Next used to stay greyed out with no reason given)
  const [stepErr, setStepErr] = useState({})
  const fe = { ...feApi, ...stepErr }
  const clearErr = (k) => setStepErr((x) => (x[k] ? Object.fromEntries(Object.entries(x).filter(([key]) => key !== k)) : x))

  // brochure reading (AP2b–AP2d, OC1)
  const [job, setJob] = useState(null)
  const [reading, setReading] = useState(false)
  const [readErr, setReadErr] = useState(null)
  // Another insurer's brochure (WRONG_COMPANY, OCR-10) is not attached to the product; its message stays on screen
  const receiveJob = (j) => {
    setJob(j)
    if (j?.status === 'WRONG_COMPANY') set('brochureFileId')(null)
  }
  useEffect(() => {
    if (!job || !['QUEUED', 'RUNNING', 'PENDING', 'PROCESSING'].includes(job.status)) return undefined
    const t = setTimeout(async () => { try { receiveJob((await api.myProducts.reading(job.id)).data) } catch (e) { setReadErr(e) } }, 2500)
    return () => clearTimeout(t)
  }, [job])
  const [brochureName, setBrochureName] = useState('')
  const [brochureSize, setBrochureSize] = useState(null)
  const [uploading, setUploading] = useState(false)
  // Figma AP2b: the file is uploaded and attached first (it stays attached even when it cannot be read) …
  const attachBrochure = async (file) => {
    setUploading(true); setReadErr(null); setJob(null)
    try {
      const fileId = (await api.files.upload(file, 'BROCHURE')).data.id
      set('brochureFileId')(fileId)
      setBrochureName(file.name); setBrochureSize(file.size)
    } catch (e) { setReadErr(e) } finally { setUploading(false) }
  }
  // … and read when the advisor presses Read brochure (AP2c). insurerId: the company chosen in step 2; a brochure
  // from another insurer is refused (WRONG_COMPANY, OCR-10).
  const startReading = async () => {
    if (!d.brochureFileId) return
    setReading(true); setReadErr(null); setReadStartedAt(Date.now())
    try { setJob((await api.myProducts.startReading({ typeId, fileId: d.brochureFileId, insurerId: insurerId || undefined })).data) } catch (e) {
      if (e?.messageId === 'OCR-07') return // reading switched off: attached, values typed by hand
      setReadErr(e)
    } finally { setReading(false) }
  }
  const [readStartedAt, setReadStartedAt] = useState(null)
  const [launchFromBrochure, setLaunchFromBrochure] = useState(false)
  // The sheet with everything read from the brochure opens by itself when the reading is done (once per reading)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetShownFor, setSheetShownFor] = useState(null)
  const [, setTick] = useState(0) // moves the progress bar between server updates
  // The brochure looks like another category (OCR-09) but the advisor is sure: read the same file anyway
  const readAnyway = async () => {
    setReading(true); setReadErr(null)
    try { setJob((await api.myProducts.startReading({ typeId, fileId: d.brochureFileId, insurerId: insurerId || undefined, ignoreCategoryCheck: true })).data) } catch (e) { setReadErr(e) } finally { setReading(false) }
  }
  const removeBrochure = () => { set('brochureFileId')(null); setBrochureName(''); setBrochureSize(null); setJob(null); setReadErr(null); setOcrJobId(null) }
  const chooseAnotherCompany = () => { removeBrochure(); setStep(1) }
  const readingNow = reading || (!!job && ['QUEUED', 'RUNNING', 'PENDING', 'PROCESSING'].includes(job.status))
  const readyToUse = !!job && ['REVIEW_REQUIRED', 'REVIEWED'].includes(job.status) && !ocrJobId
  const decide = async (row, decision, value) => {
    try { setJob((await api.myProducts.readingDecisions(job.id, { decisions: [{ section: row.section, key: row.key, decision, value: value ?? null }] })).data) } catch (e) { setReadErr(e) }
  }
  const useReading = async () => {
    try {
      const r = (await api.myProducts.readingResult(job.id, {})).data
      setOcrJobId(r.ocrJobId)
      const x = r.data || {}
      setD((s) => ({ ...s, ...Object.fromEntries(['name', 'uin', 'adultMin', 'adultMax', 'childMin', 'childMax', 'pricingMode', 'taxPercent', 'gracePeriodDays'].filter((k) => x[k] != null).map((k) => [k, x[k]])),
        launchDate: x.launchDate ? isoDay(x.launchDate) : s.launchDate, coversChildren: x.coversChildren ?? s.coversChildren,
        siOptions: x.sumInsured?.options?.join(', ') ?? s.siOptions, siMin: x.sumInsured?.min ?? s.siMin, siMax: x.sumInsured?.max ?? s.siMax, policyTerms: x.policyTerms?.join(', ') ?? s.policyTerms }))
      if (x.features) {
        // Merge page numbers from the OCR job rows so the AI indicator shows on each feature
        const pageMap = {}
        for (const row of [...(job.rows || []), ...(job.details || []), ...(job.suggestions || [])]) { if (row.key && row.page != null) pageMap[row.key] = row.page }
        const enriched = {}
        for (const [k, v] of Object.entries(x.features)) { enriched[k] = { ...v, ...(pageMap[k] != null ? { page: pageMap[k] } : {}) } }
        setFeatures(enriched)
      }
      // Auto-fill custom/suggested features as add-ons
      if (x.customFeatures?.length) {
        // These are stored separately — the frontend can show them in an "Add-ons" section
        setD((s) => ({ ...s, _customFeatures: x.customFeatures }))
      }
      if (x.details) setDetails((cur) => ({ ...cur, ...detailsFromData(form, x.details) }))
      if (x.details?.noMaxEntryAge === true && x.adultMax == null) setD((s) => ({ ...s, adultMax: 99 })) // "no maximum entry age" (Q162)
      // Auto-fill variants with sum insured from product-level extraction
      const siOpts = x.sumInsured?.options ?? []
      const siMin = siOpts.length ? String(Math.min(...siOpts)) : ''
      const siMax = siOpts.length ? String(Math.max(...siOpts)) : ''
      if (r.variants?.length) {
        setVariants(r.variants.map((v) => ({
          ...v,
          sumInsuredMin: v.sumInsuredMin ?? siMin,
          sumInsuredMax: v.sumInsuredMax ?? siMax,
          _open: false, // collapsed by default since they're auto-filled
        })))
      }
      // Product code and launch date come from the brochure too (client request, Nov 2026): the code from the UIN
      // (unique, letters and digits), else the product name's initials; the launch date when the brochure prints one,
      // else today (marked under the field).
      // Q169: only a current-style UIN (letters and digits) makes a good code; an older IRDA one (IRDA/NL-HLT/…) does not
      const uinRaw = String(x.uin ?? '').toUpperCase().replace(/\s+/g, '')
      const uin = /^[A-Z0-9]+$/.test(uinRaw) ? uinRaw : ''
      const initials = String(x.name ?? '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0].toUpperCase()).join('').slice(0, 6)
      setCode((c) => c.trim() || (uin.length >= 2 ? uin.slice(0, 20) : initials.length >= 2 ? `${initials}-01` : c))
      setLaunchFromBrochure(!!x.launchDate)
      if (!x.launchDate) setD((s) => ({ ...s, launchDate: s.launchDate || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) })) // YYYY-MM-DD, today in IST
      setSheetOpen(false); setStepErr({})
      toast('All values from the brochure are filled in. Review each step and fix anything wrong.')
      setStep(3)
    } catch (e) { setReadErr(e) }
  }
  // The reading screen stays when the reading is done: "Review filled details" fills the next steps (Figma AP2c).
  useEffect(() => {
    if (!readingNow) return undefined
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [readingNow])
  useEffect(() => {
    if (step === 2 && readyToUse && job && sheetShownFor !== job.id) { setSheetOpen(true); setSheetShownFor(job.id) }
  }, [step, readyToUse, job, sheetShownFor])

  // ── derived constants (must come before body() and JSX) ──
  const T = (types.data || [])
  const I = (insurers.data || [])
  const feats = tpl.data?.features ?? []
  const form = tpl.data?.form ?? null
  const ages = form?.entryAges ?? 'ADULT_CHILD'
  const has = (x) => x !== '' && x != null // 0 is a real value
  // Which value the server refused, in words: "Variant Standard · entryAgeMin", "Travel details · Regions covered"…
  const fieldName = (path = '') => {
    const p = String(path).replace(/^data\./, '').split('.')
    if (p[0] === 'variants' && p[1] != null) { const vn = variants.filter((v) => v.name.trim())[Number(p[1])]?.name; return [`Variant ${vn || Number(p[1]) + 1}`, ...p.slice(2)].join(' \u00b7 ') }
    if (p[0] === 'details' && p[1]) return `${form?.label ?? 'Category'} details \u00b7 ${form?.fields?.find((f) => f.key === p[1])?.label ?? p[1]}`
    if (p[0] === 'features' && p[1]) return ['Feature', feats.find((f) => f.key === p[1])?.name ?? (d._customFeatures || []).find((c) => c.key === p[1])?.name ?? p[1], ...p.slice(2)].join(' \u00b7 ')
    if (p[0] === 'customFeatures' && p[1] != null) return ['Add-on', addOnsKept[Number(p[1])]?.name ?? Number(p[1]) + 1, ...p.slice(2)].join(' \u00b7 ')
    return p.join(' \u00b7 ')
  }
  const ep = editing.data
  useEffect(() => {
    if (!editId || loaded || !ep) return
    if (ep.kind !== 'OWN') { navigate(`/products/${editId}`); return }
    if (typeId !== ep.typeId) { setTypeId(ep.typeId); setInsurerId(ep.insurerId); setCode(ep.code ?? ''); return }
    if (!tpl.data) return // the category's form is needed to read the details back
    const x = ep.publishedVersion?.entered ?? {}
    setD((s) => ({ ...s, ...Object.fromEntries(['name', 'uin', 'adultMin', 'adultMax', 'childMin', 'childMax', 'pricingMode', 'taxPercent', 'gracePeriodDays', 'nomineeRequired', 'brochureFileId', 'sourceLink'].filter((k) => x[k] != null).map((k) => [k, x[k]])),
      launchDate: x.launchDate ? isoDay(x.launchDate) : '', coversChildren: !!x.coversChildren,
      siOptions: x.sumInsured?.options?.join(', ') ?? '', siMin: x.sumInsured?.min ?? '', siMax: x.sumInsured?.max ?? '', policyTerms: (x.policyTerms ?? []).join(', ') }))
    setFeatures(Object.fromEntries(Object.entries(x.features ?? {}).map(([k, f]) => [k, f && typeof f === 'object' ? f : { value: f }])))
    if (x.details) setDetails(detailsFromData(form, x.details))
    if (x.customFeatures?.length) setD((s) => ({ ...s, _customFeatures: x.customFeatures }))
    const vs = (ep.variants ?? []).map((v) => ({ name: v.name ?? '', coverType: v.coverType ?? 'INDIVIDUAL', sumInsuredMin: v.sumInsuredMin ?? '', sumInsuredMax: v.sumInsuredMax ?? '', entryAgeMin: v.entryAgeMin ?? '', entryAgeMax: v.entryAgeMax ?? '' }))
    if (vs.length) setVariants(vs)
    setInitialVariants(JSON.stringify(vs))
    setLoaded(true)
  }, [editId, loaded, ep, typeId, tpl.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const L = form?.labels ?? { sumInsured: 'Sum insured', policyTerms: 'Policy terms (years)', adultEntryAge: 'Adult entry age' }
  const canRead = tpl.data?.brochureReading !== false
  const detailsMissing = missingRequired(form, details)
  const typeName = T.find((t) => t.id === typeId)?.name
  const insName = I.find((t) => t.id === insurerId)?.name
  // Next checks the step and marks what is missing, instead of staying greyed out without a reason.
  const stepProblems = () => {
    const e = {}
    if (step === 0 && !typeId) e._ = 'Choose a category to continue.'
    if (step === 1 && !insurerId) e._ = 'Choose a company, or add one, to continue.'
    if (step === 3) {
      const c = code.trim().toUpperCase()
      if (!c) e.code = 'Enter a product code (2 to 20 letters, digits or hyphens).'
      else if (c.length < 2 || c.length > 20 || !/^[A-Z0-9-]+$/.test(c)) e.code = 'Use 2 to 20 letters, digits or hyphens, e.g. FS-01.'
      if (!String(d.name ?? '').trim()) e.name = 'Enter the product name as printed on the brochure.'
      if (!String(d.uin ?? '').trim()) e.uin = 'Enter the IRDAI product UIN as printed on the brochure.'
      if (!d.launchDate) e.launchDate = 'Choose the launch date.'
      if (ages !== 'NONE' && Number(d.adultMin) > Number(d.adultMax)) e.adultMax = 'The highest entry age must be at least the lowest.'
      for (const f of detailsMissing) e[`details.${f.key}`] = `Enter ${String(f.label).toLowerCase()}.`
    }
    if (step === 4 && !variants.some((v) => v.name.trim())) e._ = 'Add at least one variant with a name.'
    if (step === 4 && ages !== 'NONE') {
      const bad = variants.find((v) => has(v.entryAgeMin) && has(v.entryAgeMax) && Number(v.entryAgeMin) > Number(v.entryAgeMax))
      if (bad) e._ = `In ${bad.name || 'a variant'}, the entry age "to" must be at least the "from" age.`
    }
    return e
  }
  const goNext = () => {
    const e = stepProblems()
    setStepErr(e)
    if (Object.keys(e).length) {
      const n = Object.keys(e).filter((k) => k !== '_').length
      toast(e._ ?? `Fill in the ${n === 1 ? 'field' : `${n} fields`} marked in red to continue.`, 'error')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    setStep(step + 1)
  }
  const canNext = [!!typeId, !!insurerId, true, !!code.trim() && !!d.name && !!d.uin && !detailsMissing.length, variants.some((v) => v.name.trim()), true, true][step]
  const sameCat = newCat.trim() ? T.find((t) => categoryKey(t.name) === categoryKey(newCat)) : null
  const groups = [...new Set(feats.map((f) => f.group || 'Features'))]
  const pickType = (id) => { if (id !== typeId) { setInsurerId(''); setDetails({}); setFeatures({}) } setTypeId(id) }

  const customKeys = new Set((d._customFeatures || []).map((c) => c.key))
  const keptAddOn = (f) => !!f && !f.notStated && f.value !== '' && f.value != null
  const addOnsKept = (d._customFeatures || []).filter((c) => keptAddOn(features[c.key]))
  const body = () => ({
    insurerId, typeId, code: code.trim(), ...(ocrJobId ? { ocrJobId } : {}),
    data: {
      name: d.name || undefined, uin: d.uin || undefined, launchDate: d.launchDate ? dmy(d.launchDate) : undefined,
      ...(ages !== 'NONE' ? { adultMin: Number(d.adultMin), adultMax: Number(d.adultMax) } : {}),
      coversChildren: ages === 'ADULT_CHILD' && !!d.coversChildren,
      ...(ages === 'ADULT_CHILD' && d.coversChildren ? { childMin: Number(d.childMin), childMax: Number(d.childMax) } : {}),
      sumInsured: { ...(nums(d.siOptions).length ? { options: nums(d.siOptions) } : {}), ...(d.siMin ? { min: Number(d.siMin) } : {}), ...(d.siMax ? { max: Number(d.siMax) } : {}) },
      policyTerms: nums(d.policyTerms), pricingMode: d.pricingMode, taxPercent: Number(d.taxPercent), gracePeriodDays: Number(d.gracePeriodDays), nomineeRequired: !!d.nomineeRequired,
      ...(d.brochureFileId ? { brochureFileId: d.brochureFileId } : {}), ...(d.sourceLink ? { sourceLink: d.sourceLink } : {}),
      details: detailsBody(form, details),
      // Template features: only what has a value or "Not stated" (the rest are optional and left out). Add-on
      // features from the brochure: only the ones still ticked, saved with their names as printed (Nov 2026).
      features: Object.fromEntries(Object.entries(features)
        .filter(([k, f]) => f && (customKeys.has(k) ? keptAddOn(f) : filledFeature(f)))
        .map(([k, f]) => [k, toFeatureValue(f, feats.find((x) => x.key === k)?.dataType)])),
      ...(addOnsKept.length ? { customFeatures: addOnsKept.map((c) => ({ key: c.key, name: c.name, origin: c.origin ?? 'AI_SUGGESTED', ...(c.dataType ? { dataType: c.dataType } : {}) })) } : {}),
    },
    variants: variants.filter((v) => v.name.trim()).map((v) => ({ name: v.name.trim(), coverType: (form?.variantCoverTypes !== false && v.coverType) || undefined, ...(v.sumInsuredMin ? { sumInsuredMin: Number(v.sumInsuredMin) } : {}), ...(v.sumInsuredMax ? { sumInsuredMax: Number(v.sumInsuredMax) } : {}), ...(ages !== 'NONE' && has(v.entryAgeMin) ? { entryAgeMin: Number(v.entryAgeMin) } : {}), ...(ages !== 'NONE' && has(v.entryAgeMax) ? { entryAgeMax: Number(v.entryAgeMax) } : {}), ...(v.features ? { features: v.features } : {}) })),
  })
  const publish = () => {
    if (!editId) return act(() => api.myProducts.create(body()), { invalidates: ['products'], quiet: true, success: 'Product published in your account.', onDone: (r) => navigate(`/products/${r.data.id}`) })
    const b = body()
    // Variants left as they were are not sent, so their own feature values carry over unchanged.
    const sameVariants = initialVariants === JSON.stringify(variants.map((v) => ({ name: v.name ?? '', coverType: v.coverType ?? 'INDIVIDUAL', sumInsuredMin: v.sumInsuredMin ?? '', sumInsuredMax: v.sumInsuredMax ?? '', entryAgeMin: v.entryAgeMin ?? '', entryAgeMax: v.entryAgeMax ?? '' })))
    return act(() => api.myProducts.update(editId, { version: ep.version, data: b.data, ...(sameVariants ? {} : { variants: b.variants }) }),
      { invalidates: ['products', 'product'], quiet: true, success: 'Product changes saved. Quotations from now on use the new values.', onDone: () => navigate(`/products/${editId}`) })
  }
  const addCategory = () => {
    const name = newCat.trim()
    if (!name || busy || sameCat) return
    act(() => api.myProducts.createType({ name }), { invalidates: ['my-products'], onDone: (r) => { pickType(r.data.id); setNewCat('') } })
  }
  const namedVariants = variants.map((v) => v.name.trim()).filter(Boolean)
  // Q168: sums insured in the product's currency (travel is often USD)
  const siMoney = (n) => (details?.currency && details.currency !== 'INR' ? `${details.currency} ${Number(n).toLocaleString('en-US')}` : fmtMoney(n))
  const filledFeatures = feats.filter((f) => filledFeature(features[f.key])).length // template features only (not "27 of 11")
  // While the brochure is read (Figma AP2c) the card shows what was found, marked with a sparkle.
  const readDone = !!job && ['REVIEW_REQUIRED', 'REVIEWED'].includes(job.status) && !ocrJobId
  const jobName = readDone ? (job.details ?? []).find((x) => x.key === 'name')?.value : null
  const jobVariants = readDone ? (job.variants ?? []).map((v) => v.value ?? v.label).filter(Boolean) : []
  const preview = [
    typeName,
    insName,
    jobName || d.name,
    jobVariants.length ? `${jobVariants.length} · ${jobVariants.join(', ')}` : step >= 4 && namedVariants.length ? `${namedVariants.length} · ${namedVariants.join(', ')}` : null,
    readDone && feats.length ? `${(job.rows ?? []).filter((x) => x.found).length} of ${feats.length}` : step >= 5 && feats.length ? `${filledFeatures} of ${feats.length}` : null,
  ]
  const previewSparkle = readDone || !!ocrJobId

  if (editId && editing.error) return <ErrorPanel active="products" error={editing.error} />
  if (editId && !loaded) return <LoadingPanel active="products" />
  return (
    <AppLayout active="products">
      <Header
        back={editId ? `/products/${editId}` : '/products'}
        breadcrumb={editId ? 'PRODUCTS  /  EDIT PRODUCT' : 'PRODUCTS  /  ADD MY PRODUCT'}
        title={editId ? `Edit ${d.name || 'product'}` : 'Add my product'}
        titleExtra={editId ? null : step === 2 && readingNow ? <Chip tone="violet" icon="sparkle">Reading brochure</Chip> : <Chip tone="green" icon="check">Draft saved</Chip>}
        subtitle={editId ? `${typeName ?? ''} · ${insName ?? ''}. The category and company stay as they are.` : typeName || 'Add a product the catalogue does not have'}
        search={false}
        actions={<Btn variant="outline" icon={editId ? 'x' : 'download'} onClick={() => navigate(editId ? `/products/${editId}` : '/products')}>{editId ? 'Cancel' : 'Save and exit'}</Btn>}
      />
      <FlowStepper current={step + 1} />
      <div className="mt-[35px] mb-5 flex items-start gap-5">
        <div className="flex w-[760px] shrink-0 flex-col gap-5">
          {step === 0 && (
            <StepCard title="1 · Product category" subtitle="Decides which features SkyUp’s template asks for">
              {types.loading && !types.data && <p className="text-[13px] font-medium text-muted">Loading categories…</p>}
              {types.error && <ErrorNote error={types.error} />}
              {T.length > 0 && (
                <div className="grid grid-cols-5 items-start gap-3">
                  {T.map((t) => {
                    const on = typeId === t.id
                    const look = catLook(t.name)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => pickType(t.id)}
                        className={cx('relative flex min-w-0 flex-col items-center gap-2.5 rounded-[24px] border-[2.5px] px-3 py-5 transition', look.bg, on ? 'border-blue' : 'border-transparent hover:brightness-[0.98]')}
                      >
                        {t.private && <span className="absolute top-2.5 right-2.5 rounded-[10px] bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-muted">Mine</span>}
                        <span className="flex size-14 items-center justify-center rounded-full bg-white/90 text-ink">
                          <Icon name={look.icon} size={26} />
                        </span>
                        <span className="w-full truncate text-center text-[15px] font-bold text-ink" title={t.name}>{t.name}</span>
                        {on && <Chip tone="blue" icon="check">Selected</Chip>}
                      </button>
                    )
                  })}
                </div>
              )}
              {types.data && !T.length && <p className="text-[13px] font-medium text-muted">No categories yet. Add one below.</p>}

              <div className="flex flex-col gap-3 rounded-[18px] border border-[#c9daf8] bg-[#f7f9ff] p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-full bg-white text-blue">
                    <Icon name="plus" size={16} />
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <p className="text-[14px] font-bold text-ink">Category not listed?</p>
                    <p className="text-[12px] font-medium text-muted">Create your own. It’s added only to your account, without a standard feature template.</p>
                  </div>
                </div>
                <div className="flex items-end gap-3">
                  <FlowField label="New category name *" className="flex-1">
                    <TextInput tone="white" placeholder={typeId ? 'A category is chosen above' : 'e.g. Pet insurance'} value={newCat} disabled={!!typeId} className="disabled:cursor-not-allowed disabled:opacity-60"
                      onChange={(e) => setNewCat(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCategory()} />
                  </FlowField>
                  <Btn icon="plus" disabled={!!typeId || !newCat.trim() || busy || !!sameCat} onClick={addCategory} className="disabled:cursor-not-allowed disabled:opacity-50">Add category</Btn>
                </div>
                {typeId && (
                  <p className="text-[12px] font-medium text-muted">You chose {typeName} above, so adding a new category is off.{' '}
                    <button type="button" className="font-semibold text-blue underline" onClick={() => pickType('')}>Clear the choice</button> to add one.</p>
                )}
                {sameCat && (
                  <p className="flex items-center gap-2 text-[12px] font-semibold text-[#8a5a12]">
                    <Icon name="alert" size={14} />“{sameCat.name}” is already a category.
                    <button type="button" className="underline" onClick={() => { pickType(sameCat.id); setNewCat('') }}>Choose {sameCat.name}</button>
                  </p>
                )}
                {fe.name && !sameCat && <p className="text-[12px] font-semibold text-[#b4323c]">{fe.name}</p>}
              </div>

              {typeId && (
                <Note icon="list">
                  {tpl.loading && !tpl.data
                    ? 'Loading the template…'
                    : feats.length
                      ? `${typeName} template: ${feats.length} feature${feats.length === 1 ? '' : 's'}${feats.length > 1 ? `, from ${feats[0].name.toLowerCase()} to ${feats[feats.length - 1].name.toLowerCase()}` : ''}.`
                      : `${typeName}: your own category, without a standard feature template.`}
                </Note>
              )}

              <StepFooter
                back="/products"
                backLabel="Cancel"
                next={<Btn icon="arrow" onClick={goNext}>Next: Company</Btn>}
              />
            </StepCard>
          )}
          {step === 1 && (
            <Panel className="flex flex-col gap-3">
              <PanelHead title="2 · Company" subtitle={`Insurers that sell ${typeName ?? 'this category'}, and companies you added yourself.`} />
              <Dropdown value={insurerId} onChange={setInsurerId} placeholder={insurers.loading && !insurers.data ? 'Loading companies…' : 'Choose a company'} options={I.map((i) => ({ value: i.id, label: `${i.name}${i.private ? ' (mine)' : ''}` }))} />
              {insurers.error && <ErrorNote error={insurers.error} />}
              {insurers.data && !I.length && <p className="text-[13px] font-medium text-muted">No companies sell {typeName} yet. Add one below.</p>}
              <div className="flex items-end gap-3"><Field label="Add a company" value={newCo} onChange={setNewCo} disabled={!!insurerId} placeholder={insurerId ? 'A company is chosen above' : 'Company not listed? Type its name'} />
                <SmallButton variant="outline" icon="plus" className="mb-[7px]" disabled={!!insurerId || !newCo.trim() || busy} onClick={() => act(() => api.myProducts.createInsurer({ name: newCo.trim() }), { invalidates: ['my-products'], onDone: (r) => { setInsurerId(r.data.id); setNewCo('') } })}>Add</SmallButton></div>
              {insurerId && (
                <p className="text-[12px] font-medium text-muted">You chose {insName} above, so adding a new company is off.{' '}
                  <button type="button" className="font-semibold text-blue underline" onClick={() => setInsurerId('')}>Clear the choice</button> to add one.</p>
              )}
            </Panel>
          )}
          {step === 2 && (() => {
            // Figma AP2b (upload) → AP2c (reading). Problems (failed, another category or company) keep their own rows.
            const running = readingNow && !!job
            const done = !!job && ['REVIEW_REQUIRED', 'REVIEWED'].includes(job.status)
            const showReading = canRead && (running || done || (reading && !!d.brochureFileId))
            const footer = (next) => (
              <>
                <div className="h-px bg-line" />
                <div className="flex items-center gap-3">
                  <Btn variant="outline" onClick={() => setStep(1)} disabled={!!editId}>Back</Btn>
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-muted"><Icon name="check" size={16} className="text-[#127650]" />Draft saved</span>
                  <span className="flex-1" />
                  {next}
                </div>
              </>
            )
            const problems = (
              <>
                {readErr && <ErrorNote error={readErr} />}
                {job?.status === 'FAILED' && (
                  <div className="flex items-center gap-3 rounded-[16px] bg-[#fbebec] px-4 py-3 text-[13px] font-semibold text-[#b4323c]"><Icon name="alert" size={16} /><span className="flex-1">{job.error ? `The brochure could not be read (${job.error}).` : 'The brochure could not be read.'} Try again, or skip and fill in manually.</span>
                    <SmallButton variant="outline" onClick={async () => { try { setReadErr(null); setReadStartedAt(Date.now()); setJob((await api.myProducts.readingRetry(job.id, {})).data) } catch (e) { setReadErr(e) } }}>Try again</SmallButton></div>
                )}
                {job?.status === 'WRONG_CATEGORY' && (
                  <div className="flex items-center gap-3 rounded-[16px] bg-[#fbebec] px-4 py-3 text-[13px] font-semibold text-[#b4323c]"><Icon name="alert" size={16} /><span className="flex-1">{job.message ?? 'This brochure does not look like this category.'}</span>
                    <SmallButton variant="outline" disabled={reading} onClick={readAnyway}>Read anyway</SmallButton>
                    <SmallButton variant="ghost" onClick={removeBrochure}>Upload another</SmallButton></div>
                )}
                {job?.status === 'WRONG_COMPANY' && (
                  <div className="flex items-center gap-3 rounded-[16px] bg-[#fbebec] px-4 py-3 text-[13px] font-semibold text-[#b4323c]"><Icon name="alert" size={16} /><span className="flex-1">{job.message ?? 'This brochure is from another company than the one you chose.'}</span>
                    <SmallButton variant="outline" onClick={chooseAnotherCompany}>Choose another company</SmallButton>
                    <SmallButton variant="ghost" onClick={removeBrochure}>Upload another</SmallButton></div>
                )}
              </>
            )

            if (showReading) {
              // Progress: server stage (QUEUED → READING_PAGES → EXTRACTING → done), eased between updates
              const secs = readStartedAt ? (Date.now() - readStartedAt) / 1000 : 0
              const stage = done ? 'DONE' : job?.stage ?? (job?.status === 'PROCESSING' ? 'READING_PAGES' : 'QUEUED')
              const band = { QUEUED: [5, 15], READING_PAGES: [15, 50], EXTRACTING: [55, 92], DONE: [100, 100] }[stage] ?? [5, 15]
              const pct = Math.round(Math.min(band[1], band[0] + secs * (stage === 'EXTRACTING' ? 2 : 3)))
              const title = done ? 'Brochure read' : stage === 'EXTRACTING' ? 'Extracting variants and features…' : 'Reading the pages…'
              const sub = [brochureName || 'brochure', job?.pageCount ? `${job.pageCount} page${job.pageCount === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
              const order = ['Uploaded', 'Reading pages', 'Extracting', 'Ready to review']
              const at = done ? 4 : stage === 'EXTRACTING' ? 2 : 1
              const stages = []
              order.forEach((label, i) => {
                const state = i < at ? 'done' : i === at ? 'active' : 'todo'
                if (i > 0) stages.push(<span key={`l${i}`} className={cx('h-0.5 flex-1', state === 'todo' ? 'bg-line' : 'bg-navy')} />)
                stages.push(
                  <span key={label} className="flex items-center gap-2">
                    <span className={cx('flex size-[26px] items-center justify-center rounded-full', state === 'done' && 'bg-navy text-white', state === 'active' && 'border-2 border-violet bg-white text-violet', state === 'todo' && 'bg-panel text-[11px] font-bold text-muted')}>
                      {state === 'done' ? <Icon name="check" size={13} /> : state === 'active' ? <Icon name="clock" size={13} /> : i + 1}
                    </span>
                    <span className={cx('text-[12px] font-semibold', state === 'todo' ? 'text-muted' : 'text-ink')}>{label}</span>
                  </span>,
                )
              })
              const det = (k) => (job?.details ?? []).find((x) => x.key === k)?.value || null
              const vnames = (job?.variants ?? []).map((v) => v.value ?? v.label).filter(Boolean)
              const featFound = (job?.rows ?? []).filter((x) => x.found).length
              const found = [
                { label: 'Company (matches your pick)', value: job?.company?.name ?? insName, done: !!job },
                { label: 'Product', value: det('name'), done },
                { label: 'UIN', value: det('uin'), done },
                { label: 'Variants', value: vnames.length ? `${vnames.length} · ${vnames.join(', ')}` : done ? 'None found' : null, done },
                { label: 'Features', value: done ? `${featFound} of ${feats.length} template features` : null, done },
              ]
              return (
                <StepCard title="3 · Reading the brochure" subtitle="Usually under a minute. You can leave this page; we’ll notify you." chip={done ? <Chip tone="green" icon="check">Read</Chip> : <Chip tone="violet" icon="clock">Reading</Chip>}>
                  <div className="flex flex-col gap-3.5 rounded-[22px] bg-violet-cta p-5">
                    <div className="flex items-center gap-3">
                      <span className="flex size-12 items-center justify-center rounded-full bg-white text-violet"><Icon name="sparkle" size={22} /></span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <p className="text-[15px] font-bold text-ink">{title}</p>
                        <p className="truncate text-[12px] font-medium text-violet">{sub}</p>
                      </div>
                      <span className="w-12 text-right text-[18px] font-bold text-violet">{pct}%</span>
                    </div>
                    <div className="h-2 overflow-clip rounded-[4px] bg-white/70"><div className="h-full rounded-[4px] bg-violet transition-[width] duration-700" style={{ width: `${pct}%` }} /></div>
                  </div>
                  <div className="flex h-[26px] items-center gap-2.5">{stages}</div>
                  <div className="flex flex-col gap-2">
                    <p className="text-[13px] font-semibold text-ink">{done ? 'Found in the brochure' : 'Found so far'}</p>
                    {found.map((f) => (
                      <div key={f.label} className="flex h-[42px] items-center gap-2.5 rounded-[14px] bg-panel px-3.5">
                        <span className={cx('flex size-[22px] items-center justify-center rounded-full', f.done && f.value ? 'bg-[#e7f4ee] text-[#127650]' : 'bg-violet-50 text-violet')}><Icon name={f.done && f.value ? 'check' : 'clock'} size={12} /></span>
                        <span className="flex-1 text-[12px] font-medium text-muted">{f.label}</span>
                        <span className={cx('truncate text-[13px] font-bold', f.value ? 'text-ink' : 'text-muted')}>{f.value ?? (f.done ? 'Not found: you can type it' : 'Looking…')}</span>
                      </div>
                    ))}
                  </div>
                  {problems}
                  {footer(<>
                    {done && <Btn variant="outline" icon="list" onClick={() => setSheetOpen(true)}>All fetched details</Btn>}
                    <Btn icon="arrow" disabled={!done} className="disabled:cursor-not-allowed disabled:opacity-50" onClick={useReading}>Review filled details</Btn>
                  </>)}
                </StepCard>
              )
            }

            const mb = brochureSize ? `${(brochureSize / 1048576).toFixed(1)} MB · ` : ''
            const pick = (files) => { const f = files?.[0]; if (f) attachBrochure(f) }
            return (
              <StepCard title={canRead ? '3 · Upload the brochure' : '3 · Attach the brochure'} subtitle={canRead ? 'We read it and fill in the next steps for you' : 'Attached to the product, so you and your customers can open it later'}
                chip={canRead ? <Chip tone="pink" icon="sparkle">Premium · auto-fill</Chip> : null}>
                {/* Figma AP2b: the drop area stays; choosing another file replaces the one attached */}
                {(
                  <div className="flex flex-col items-center gap-2.5 rounded-[24px] border border-dashed border-[#9db8ee] bg-[#f7f9ff] p-7"
                    onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files) }}>
                    <span className="flex size-16 items-center justify-center rounded-full bg-blue-50 text-blue"><Icon name="upload" size={28} /></span>
                    <p className="text-[16px] leading-5 font-bold text-ink">{uploading ? 'Uploading…' : 'Drop the brochure here'}</p>
                    <p className="text-[12px] leading-[15px] font-medium text-muted">{api.files.hint('BROCHURE') || 'PDF, JPG or PNG · up to 20 MB'}</p>
                    <div className="flex gap-2">
                      <label className={cx('inline-flex h-9 cursor-pointer items-center gap-2 rounded-[18px] bg-navy pr-3.5 pl-3 text-[13px] font-semibold text-white hover:bg-navy-700', uploading && 'pointer-events-none opacity-60')}>
                        <Icon name="folder" size={16} />Choose file
                        <input type="file" accept={api.files.accept('BROCHURE')} className="hidden" onChange={(e) => { const f = e.target.files; pick(f); e.target.value = '' }} />
                      </label>
                      <label className={cx('inline-flex h-9 cursor-pointer items-center gap-2 rounded-[18px] border border-line bg-white pr-3.5 pl-3 text-[13px] font-semibold text-ink hover:bg-tile', uploading && 'pointer-events-none opacity-60')}>
                        <Icon name="phone" size={16} />Camera
                        <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files; pick(f); e.target.value = '' }} />
                      </label>
                    </div>
                  </div>
                )}
                {d.brochureFileId && (
                  <div className="flex items-center gap-3 rounded-[18px] bg-panel p-3.5">
                    <span className="flex h-12 w-10 items-center justify-center rounded-[12px] bg-pink-100 text-[#b4325a]"><Icon name="folder" size={18} /></span>
                    <button type="button" className="flex min-w-0 flex-1 flex-col gap-0.5 text-left" onClick={() => window.open(api.files.url(d.brochureFileId), '_blank')}>
                      <span className="truncate text-[14px] font-bold text-ink">{brochureName || 'Brochure'}</span>
                      <span className="text-[12px] font-medium text-[#127650]">{mb}uploaded</span>
                    </button>
                    <button type="button" aria-label="Remove file" onClick={removeBrochure} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-muted shadow-[0px_4px_10px_-4px_rgba(19,41,75,0.15)] hover:bg-tile"><Icon name="x" size={13} /></button>
                  </div>
                )}
                {canRead && (
                  <>
                    <p className="text-[13px] font-semibold text-ink">We’ll fill these for you</p>
                    <div className="flex gap-2.5">
                      {[['list', 'Product details'], ['users', 'Variants'], ['check', 'Features']].map(([icon, l]) => (
                        <span key={l} className="flex flex-1 items-center gap-2 rounded-[14px] bg-violet-50 px-3 py-2.5 text-[12px] font-bold text-violet"><Icon name={icon} size={14} />{l}</span>
                      ))}
                    </div>
                  </>
                )}
                {!canRead && d.brochureFileId && <p className="text-[12px] font-medium text-muted">Reading brochures automatically is not set up on this server, so type the values in the next steps.</p>}
                <button type="button" onClick={() => setStep(3)} className="flex items-center gap-2 self-start text-[13px] font-bold text-blue hover:underline">
                  <Icon name="edit" size={15} />{d.brochureFileId && !canRead ? 'Continue and fill in manually' : 'Skip and fill in manually'}
                </button>
                {problems}
                {footer(canRead
                  ? <Btn icon="sparkle" disabled={!d.brochureFileId || uploading || reading} className="disabled:cursor-not-allowed disabled:opacity-50" onClick={startReading}>{reading ? 'Starting…' : 'Read brochure'}</Btn>
                  : <Btn icon="arrow" onClick={() => setStep(3)}>Next</Btn>)}
              </StepCard>
            )
          })()}
          {step === 3 && (
            <Panel className="flex flex-col gap-4">
              <PanelHead title="4 &middot; Product details" subtitle={form ? `As printed on the insurer's brochure. ${typeName}.` : "As printed on the insurer's brochure"} />
              {ocrJobId && (
                <div className="flex flex-col gap-2.5 rounded-[18px] bg-[linear-gradient(to_right,#f0ecfb,#e6dffb)] px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <span className="flex size-9 items-center justify-center rounded-full bg-white text-[#5b3fb8]"><Icon name="sparkle" size={17} /></span>
                    <div className="flex flex-1 flex-col gap-0.5">
                      <p className="text-[13px] font-bold text-ink">Read by AI from the brochure. Check each value.</p>
                      <p className="text-[12px] font-medium text-[#5b3fb8]">Fix anything that’s wrong before you continue.</p>
                    </div>
                    <Chip tone="violet" icon="sparkle">Auto-filled</Chip>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-x-3.5 gap-y-[18px]">
                <Field label="Product name *" value={d.name} onChange={set('name')} error={(fe.name ?? fe['data.name'])} />
                <Field label="IRDAI product UIN *" value={d.uin} onChange={set('uin')} error={(fe.uin ?? fe['data.uin'])} hint="Printed on every quotation" />
                <Field label="Product code *" value={code} onChange={(v) => { clearErr('code'); setCode(v) }} error={fe.code} hint={ocrJobId ? 'Made from the UIN on the brochure; change it if you like' : 'Your own short code, e.g. FS-01'} />
                <Field label="Launch date *" type="date" value={d.launchDate} onChange={set('launchDate')} error={(fe.launchDate ?? fe['data.launchDate'])} hint={ocrJobId ? (launchFromBrochure ? 'Read from the brochure' : 'Not printed in the brochure: set to today. Change it if you know the launch date.') : undefined} />
              </div>
              {ages !== 'NONE' && <div className="flex gap-3"><Field label={`${L.adultEntryAge} from`} type="number" value={d.adultMin} onChange={set('adultMin')} /><Field label="to" type="number" value={d.adultMax} onChange={set('adultMax')} error={(fe.adultMax ?? fe['data.adultMax'])} /></div>}
              {ages === 'ADULT_CHILD' && <Field type="checkbox" label="Covers children" value={d.coversChildren} onChange={set('coversChildren')} />}
              {ages === 'ADULT_CHILD' && d.coversChildren && <div className="flex gap-3"><Field label="Child age from" type="number" value={d.childMin} onChange={set('childMin')} /><Field label="to" type="number" value={d.childMax} onChange={set('childMax')} /></div>}
              <div className="flex gap-3"><Field label={`${L.sumInsured} options (${details?.currency && details.currency !== 'INR' ? details.currency : '₹'}, comma separated)${form?.sumInsuredOptional ? ' · optional' : ''}`} value={d.siOptions} onChange={set('siOptions')} placeholder="500000, 1000000" error={(fe.sumInsured ?? fe['data.sumInsured'])} /><Field label="or range from" type="number" value={d.siMin} onChange={set('siMin')} /><Field label="to" type="number" value={d.siMax} onChange={set('siMax')} /></div>
              {/* Q167: Home brochures give no sum insured: it is worked out per property, so it may stay empty */}
              {form?.sumInsuredOptional && <p className="-mt-1.5 text-[12px] font-medium text-muted">Leave empty if the brochure gives no limits: the sum insured is worked out for each property (built-up area × construction cost) and typed in the quotation.</p>}
              <div className="flex gap-3"><Field label={L.policyTerms} value={d.policyTerms} onChange={set('policyTerms')} placeholder="1, 2, 3" /><Field label="Tax %" type="number" value={d.taxPercent} onChange={set('taxPercent')} /><Field label="Grace period (days)" type="number" value={d.gracePeriodDays} onChange={set('gracePeriodDays')} /></div>
              {form && <ProductDetailsForm form={form} values={details} onChange={setDetails} errors={fe} />}
              {detailsMissing.length > 0 && <p className="text-[12px] font-semibold text-[#8a5a12]">Still needed for {form.label}: {detailsMissing.map((f) => f.label).join(', ')}.</p>}
              <Field label="How the premium is worked out" type="select" value={d.pricingMode} onChange={set('pricingMode')} options={[{ value: 'MANUAL_ENTRY', label: 'Typed from the insurer portal at each quotation' }, { value: 'RATE_TABLE', label: 'From my rate table (add a price version after publishing)' }]} />
              <Field type="checkbox" label="Nominee required" value={d.nomineeRequired} onChange={set('nomineeRequired')} />
              <Field label="Source link" value={d.sourceLink} onChange={set('sourceLink')} placeholder="https://" />
            </Panel>
          )}
          {step === 4 && (() => {
            const vNames = variants.filter((v) => v.name).map((v) => v.name)
            return (
            <Panel className="flex flex-col gap-3.5">
              <PanelHead title="5 · Variants" subtitle="Each variant can differ in cover type, sum insured and ages" right={ocrJobId && <Chip tone="violet" icon="sparkle">Auto-filled from brochure</Chip>} />
              {ocrJobId && (
                <div className="flex items-center gap-3 rounded-[18px] bg-[linear-gradient(to_right,#f0ecfb,#e6dffb)] px-4 py-3">
                  <span className="flex size-10 items-center justify-center rounded-full bg-white text-[#5b3fb8]"><Icon name="sparkle" size={18} /></span>
                  <div className="flex flex-1 flex-col gap-0.5">
                    <p className="text-[13px] font-bold text-ink">Read by AI from the brochure. Check each value.</p>
                    <p className="text-[12px] font-medium text-[#5b3fb8]">Compare with the highlighted page on the right. Fix anything that’s wrong.</p>
                  </div>
                  <span className="text-[13px] font-bold text-[#5b3fb8]">{vNames.length} of {variants.length} checked</span>
                </div>
              )}
              {variants.map((v, i) => {
                const expanded = v._open !== false
                return (
                  <div key={i} className={cx('flex flex-col gap-3.5 rounded-[22px] p-[18px]', expanded ? 'border border-[#c9daf8] bg-[#f3f7ff]' : 'bg-panel')}>
                    <div className="flex h-8 items-center gap-3">
                      {v.name && <span className="rounded-[12px] bg-navy px-3 py-1.5 text-[13px] font-bold text-white">{v.name}</span>}
                      <span className="text-[13px] font-semibold text-ink-2">{v.coverType === 'FLOATER' ? 'Family floater' : 'Individual'}</span>
                      <span className="flex-1" />
                      <button type="button" className="flex size-8 items-center justify-center rounded-full bg-white text-ink hover:bg-line" onClick={() => setVariants(variants.map((y, j) => (j === i ? { ...y, _open: !expanded } : y)))}><Icon name="edit" size={14} /></button>
                      {variants.length > 1 && <button type="button" className="flex size-8 items-center justify-center rounded-full bg-white text-muted hover:text-[#b4323c]" onClick={() => setVariants(variants.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>}
                    </div>
                    {!expanded && <p className="text-[12px] font-medium text-muted">{[
                      v.sumInsuredMin || v.sumInsuredMax ? `\u20b9${v.sumInsuredMin || '?'} \u2013 \u20b9${v.sumInsuredMax || '?'}` : null,
                      ages !== 'NONE' && (has(v.entryAgeMin) || has(v.entryAgeMax)) ? `Age ${has(v.entryAgeMin) ? v.entryAgeMin : '?'} \u2013 ${has(v.entryAgeMax) ? v.entryAgeMax : '?'}` : null,
                    ].filter(Boolean).join(' \u00b7 ') || 'Sum insured and ages to be added.'}</p>}
                    {expanded && (
                      <>
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-semibold text-ink">Cover type</span>
                          {['INDIVIDUAL', 'FLOATER'].map((c) => (
                            <button key={c} type="button" onClick={() => setVariants(variants.map((y, j) => (j === i ? { ...y, coverType: c } : y)))}
                              className={cx('flex h-[34px] shrink-0 items-center gap-1.5 rounded-[18px] border pr-3.5 text-[13px] font-semibold whitespace-nowrap',
                                v.coverType === c ? 'border-blue bg-blue-50 pl-2.5 text-blue' : 'border-line bg-white pl-3.5 text-muted')}>
                              {v.coverType === c && <Icon name="check" size={14} />}{c === 'INDIVIDUAL' ? 'Individual' : 'Family floater'}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-3">
                          <Field label={`${L.sumInsured} from`} type="number" inputClassName="border border-line bg-white" value={v.sumInsuredMin} onChange={(x) => setVariants(variants.map((y, j) => (j === i ? { ...y, sumInsuredMin: x } : y)))} />
                          <Field label={`${L.sumInsured} up to`} type="number" inputClassName="border border-line bg-white" value={v.sumInsuredMax} onChange={(x) => setVariants(variants.map((y, j) => (j === i ? { ...y, sumInsuredMax: x } : y)))} />
                          {ages !== 'NONE' && <>
                            <Field label="Entry age from" type="number" min={0} inputClassName="border border-line bg-white" value={v.entryAgeMin ?? ''} onChange={(x) => setVariants(variants.map((y, j) => (j === i ? { ...y, entryAgeMin: x } : y)))} />
                            <Field label="Entry age to" type="number" min={0} inputClassName="border border-line bg-white" value={v.entryAgeMax ?? ''} onChange={(x) => setVariants(variants.map((y, j) => (j === i ? { ...y, entryAgeMax: x } : y)))} />
                          </>}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
              <button type="button" onClick={() => setVariants([...variants, { name: '', coverType: 'INDIVIDUAL', sumInsuredMin: '', sumInsuredMax: '', _open: true }])} className="flex h-[46px] items-center justify-center gap-2 rounded-[20px] border border-dashed border-[#9db8ee] text-[13px] font-bold text-blue hover:bg-[#f7f9ff]"><Icon name="plus" size={16} />Add variant</button>
            </Panel>
            )
          })()}
          {step === 5 && (() => {
            const filled = feats.filter((f) => filledFeature(features[f.key])).length
            const total = feats.length
            // Q165: values the reading found unusual for the feature, while the advisor has not changed them
            const readRow = Object.fromEntries((job?.rows || []).map((r) => [r.key, r]))
            const checkOf = (key) => { const r = readRow[key]; const cur = features[key]; return r?.check && cur && !cur.notStated && String(cur.value ?? '') === String(r.value ?? '') ? r.check : null }
            const toCheck = feats.filter((f) => checkOf(f.key)).length
            const vNames = variants.filter((v) => v.name).map((v) => v.name)
            return (
            <Panel className="flex flex-col gap-4">
              <PanelHead title="6 · Features" subtitle={ocrJobId ? 'Features found in the brochure are ticked and saved with its own words. The rest are optional: fill them in or leave them out.' : 'All optional: fill in what the brochure states, or tick "Not stated".'} right={ocrJobId && <Chip tone="violet" icon="sparkle">Auto-filled from brochure</Chip>} />
              {ocrJobId && (
                <div className="flex items-center gap-3 rounded-[18px] bg-[linear-gradient(to_right,#f0ecfb,#e6dffb)] px-4 py-3">
                  <span className="flex size-10 items-center justify-center rounded-full bg-white text-[#5b3fb8]"><Icon name="sparkle" size={18} /></span>
                  <div className="flex flex-1 flex-col gap-0.5">
                    <p className="text-[13px] font-bold text-ink">{filled} of {total} ticked{toCheck ? <span className="text-[#9a5b00]"> · {toCheck} to check</span> : null}</p>
                    <p className="text-[12px] font-medium text-[#5b3fb8]">Ticked: found in the brochure. Unticked ones are optional and can be left out; you can publish without them.</p>
                  </div>
                </div>
              )}
              {tpl.error && <div className="flex items-center gap-3"><ErrorNote error={tpl.error} /><SmallButton variant="outline" icon="refresh" onClick={tpl.refetch}>Try again</SmallButton></div>}

              {/* Column header when variants exist */}
              {vNames.length > 1 && (
                <div className="flex h-4 gap-3 pr-2.5 pl-3 text-[11px] font-bold tracking-[0.4px] text-muted">
                  <span className="w-6" />
                  <span className="w-[232px]">FEATURE</span>
                  {vNames.map((n) => <span key={n} className="w-[140px]">{n.toUpperCase()}</span>)}
                </div>
              )}

              {groups.map((g) => (
                <div key={g} className="flex flex-col gap-2">
                  <p className="text-[12px] font-bold tracking-wide text-muted uppercase">{g}</p>
                  {feats.filter((f) => (f.group || 'Features') === g).map((f) => {
                    const cur = features[f.key] ?? {}
                    const setF = (patch) => setFeatures({ ...features, [f.key]: { ...cur, ...patch } })
                    const hasAiValue = ocrJobId && (cur.page != null || (cur.value != null && cur.value !== ''))
                    const hasSomething = filledFeature(cur)
                    const check = checkOf(f.key)
                    return (
                      <div key={f.key} className={cx('flex items-center gap-3 rounded-[16px] border py-2.5 pr-2.5 pl-3',
                        check ? 'border-[#f0b45a] bg-[#fff8ec]' : hasAiValue ? 'border-[#c9daf8] bg-[#f5f9ff]' : cur.notStated ? 'border-[#f1d9a8] bg-[#fff9ef]' : 'border-line bg-white')}>
                        {ocrJobId && <input type="checkbox" checked={hasSomething} onChange={(e) => { if (!e.target.checked) setF({ value: null, notStated: false, asPrinted: null, printedName: null, cover: null }); }} className="size-[18px] shrink-0 accent-[#13294b]" />}
                        <div className="flex w-[232px] shrink-0 flex-col gap-[3px]">
                          <span className={cx('text-[13px] leading-4 font-bold', hasSomething ? 'text-ink' : 'text-ink-2')}>{f.name}</span>
                          {hasAiValue && (
                            <span className="flex h-[14px] items-center gap-1 text-[11px] font-semibold text-[#5b3fb8]">
                              <Icon name="sparkle" size={11} />From brochure{cur.page != null ? ` · p${cur.page}` : ''}
                            </span>
                          )}
                          {cur.printedName && cur.printedName.toLowerCase() !== f.name.toLowerCase() && <span className="text-[11px] font-medium text-muted">In the brochure: {cur.printedName}</span>}
                          {!hasAiValue && !ocrJobId && <span className="text-[11px] font-medium text-muted">{f.dataType}</span>}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex items-center gap-2">
                          {f.dataType === 'Yes/No'
                            ? <Dropdown className="flex-1" buttonClassName="h-[34px]" value={cur.value === true ? 'yes' : cur.value === false ? 'no' : ''} disabled={cur.notStated} onChange={(v) => setF({ value: v === '' ? null : v === 'yes' })} options={[['', '\u2014'], ['yes', 'Yes'], ['no', 'No']]} />
                            : <input value={textValue(cur.value)} disabled={cur.notStated} inputMode={NUMERIC_TYPES.has(f.dataType) ? 'decimal' : undefined} onChange={(e) => setF({ value: e.target.value })} className={cx(inputCls, 'h-[34px] min-w-0 flex-1 rounded-[10px] border border-line bg-white px-2.5 text-[13px] font-semibold')} placeholder={f.help ?? UNIT_HINT[f.dataType] ?? ''} />}
                          {/* Q163: in the base plan, optional for extra premium, or not covered */}
                          <Dropdown className="w-[168px] shrink-0" buttonClassName="h-[34px]" minWidth={180} aria-label={`How ${f.name} is offered`} value={cur.cover ?? ''} disabled={cur.notStated} onChange={(v) => setF({ cover: v || null })} options={COVER_OPTIONS} />
                          </div>
                          {/* the brochure's own words, saved with the value (Nov 2026) */}
                          {check && <p className="flex items-center gap-1 text-[11px] font-semibold text-[#9a5b00]"><Icon name="alert" size={11} />{check}</p>}
                          {cur.asPrinted && hasSomething && <p className="line-clamp-2 text-[11px] font-medium text-muted italic" title={cur.asPrinted}>“{cur.asPrinted}”</p>}
                        </div>
                        <label className="flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-muted"><input type="checkbox" checked={!!cur.notStated} onChange={(e) => setF({ notStated: e.target.checked, value: e.target.checked ? null : cur.value, cover: e.target.checked ? null : cur.cover })} className="accent-[#13294b]" />Not stated</label>
                      </div>
                    )
                  })}
                </div>
              ))}
              {tpl.data && !feats.length && <p className="text-[13px] font-medium text-muted">This category has no feature template.</p>}

              {/* Add-ons: AI-suggested features not in the template */}
              {ocrJobId && (() => {
                const customs = (d._customFeatures || [])
                const addOnKeys = customs.map((c) => c.key)
                const addOnFeatures = addOnKeys.filter((k) => features[k] && !features[k].notStated)
                if (!customs.length) return null
                return (
                  <>
                    <div className="h-px bg-line" />
                    <div className="flex items-center gap-2.5">
                      <div className="flex flex-1 flex-col gap-0.5">
                        <p className="text-[14px] font-bold text-ink">Add-on features from brochure</p>
                        <p className="text-[12px] font-medium text-muted">Other benefits the brochure states, in its own words. Untick to leave one out.</p>
                      </div>
                      <span className="text-[13px] font-bold text-[#5b3fb8]">{addOnFeatures.length} of {customs.length} included</span>
                    </div>
                    {customs.map((c) => {
                      const cur = features[c.key] ?? {}
                      const setF = (patch) => setFeatures({ ...features, [c.key]: { ...cur, ...patch } })
                      const included = !cur.notStated && cur.value != null && cur.value !== ''
                      return (
                        <div key={c.key} className={cx('flex items-center gap-3 rounded-[16px] border py-2.5 pr-2.5 pl-3', included ? 'border-[#c9daf8] bg-[#f5f9ff]' : 'border-line bg-white')}>
                          <input type="checkbox" checked={included} onChange={(e) => { if (!e.target.checked) setF({ value: null, notStated: true }); else setF({ notStated: false }) }} className="size-[18px] shrink-0 accent-[#13294b]" />
                          <div className="flex w-[232px] shrink-0 flex-col gap-[3px]">
                            <span className={cx('text-[13px] leading-4 font-bold', included ? 'text-ink' : 'text-ink-2')}>{c.name}</span>
                            <span className="flex h-[14px] items-center gap-1 text-[11px] font-semibold text-[#5b3fb8]">
                              <Icon name="sparkle" size={11} />Add-on{cur.page != null ? ` \u00b7 p${cur.page}` : ''}
                            </span>
                          </div>
                          <div className="flex flex-1 items-center gap-2">
                            {c.dataType === 'Yes/No'
                              ? <Dropdown className="flex-1" buttonClassName="h-[34px]" value={cur.value === true ? 'yes' : cur.value === false ? 'no' : ''} onChange={(v) => setF({ value: v === '' ? null : v === 'yes' })} options={[['', '\u2014'], ['yes', 'Yes'], ['no', 'No']]} />
                              : <input value={cur.value ?? ''} onChange={(e) => setF({ value: e.target.value })} className={cx(inputCls, 'h-[34px] flex-1 rounded-[10px] border border-line bg-white px-2.5 text-[13px] font-semibold')} />}
                          </div>
                          <button type="button" className="flex size-7 items-center justify-center rounded-full text-muted hover:text-[#b4323c]" onClick={() => { const f2 = { ...features }; delete f2[c.key]; setFeatures(f2); setD((s) => ({ ...s, _customFeatures: (s._customFeatures || []).filter((x) => x.key !== c.key) })) }}><Icon name="x" size={14} /></button>
                        </div>
                      )
                    })}
                  </>
                )
              })()}
            </Panel>
            )
          })()}
          {step === 6 && (
            <Panel className="flex flex-col gap-3">
              <PanelHead title="7 · Review and publish" />
              {[['Category', typeName], ['Company', insName], ['Code', code], ['Name', d.name], ['UIN', d.uin], ...(ages !== 'NONE' ? [[L.adultEntryAge, `${d.adultMin}–${d.adultMax}`]] : []), ...(form?.fields?.length ? [[`${form.label} details`, `${Object.keys(detailsBody(form, details)).length} of ${form.fields.length} filled`]] : []), ['Brochure', d.brochureFileId ? 'Attached' : 'None'], [L.sumInsured, nums(d.siOptions).map(siMoney).join(', ') || (d.siMin ? `${siMoney(d.siMin)}–${siMoney(d.siMax)}` : '—')], ['Policy terms', d.policyTerms], ['Pricing', d.pricingMode === 'RATE_TABLE' ? 'Rate table' : 'Typed at quotation'], ['Variants', variants.map((v) => v.name).filter(Boolean).join(', ')], ['Features filled', `${filledFeatures} of ${feats.length}`], ['From brochure', ocrJobId ? 'Yes' : 'No']].map(([k, v]) => (
                <div key={k} className="flex justify-between text-[13px]"><span className="font-medium text-muted">{k}</span><span className="font-semibold text-ink">{v || '—'}</span></div>
              ))}
              <ErrorNote error={error} />
              {error?.fields?.length > 0 && (
                <ul className="flex flex-col gap-1 rounded-[14px] bg-[#fff7f7] px-3.5 py-2.5 text-[12px] font-medium text-[#b4323c]">
                  {error.fields.map((x, n) => <li key={n}><span className="font-bold">{fieldName(x.field)}</span>{x.message ? ` \u2014 ${x.message}` : ''}</li>)}
                </ul>
              )}
            </Panel>
          )}
          {step > 0 && step !== 2 && <div className="flex justify-between">
            <SmallButton variant="outline" disabled={step === 0 || (!!editId && step <= 2)} onClick={() => setStep(step - 1)}>Back</SmallButton>
            {step === 2 && readingNow ? <SmallButton variant="navy" disabled className="disabled:cursor-not-allowed disabled:opacity-50">Reading the brochure…</SmallButton>
              : step < 6 ? <SmallButton variant="navy" icon="arrow" onClick={goNext}>{step === 2 && !job && !d.brochureFileId ? 'Skip' : 'Next'}</SmallButton>
              : <SmallButton variant="navy" icon="check" disabled={busy} onClick={publish}>{busy ? (editId ? 'Saving…' : 'Publishing…') : editId ? 'Save changes' : 'Publish product'}</SmallButton>}
          </div>}
        </div>
        <PreviewCard values={preview} sparkle={previewSparkle} />
        {sheetOpen && job && <FetchedSheet job={job} features={feats} brochureName={brochureName} onUse={useReading} onClose={() => setSheetOpen(false)} />}
      </div>
    </AppLayout>
  )
}

/* ═════════════ PV1 / PV2 · My price versions ═════════════ */
export function LivePriceVersions() {
  const { id } = useParams()
  const product = useQuery(['product', id], () => api.products.get(id))
  // Manual-entry products have no price table: nothing else to load (the calls would only answer "not allowed")
  const rated = product.data ? product.data.publishedVersion?.data?.pricingMode === 'RATE_TABLE' : false
  const list = useQuery(['product', id, 'prices'], () => api.products.prices(id), { enabled: rated })
  const tpl = useQuery(['product', id, 'price-template'], () => api.products.priceTemplate(id), { enabled: rated })
  const ref = useQuery(['product', id, 'price-ref'], () => api.products.referencePrices(id), { enabled: rated })
  const [add, setAdd] = useState(false)
  const { act, busy } = useAct()
  if (product.error) return <ErrorPanel active="products" error={product.error} back="/products" />
  if (!product.data) return <LoadingPanel active="products" />
  const p = product.data
  const crumb = `CATALOGUE  /  PRODUCTS  /  ${(p.publishedVersion?.data?.name ?? p.code).toUpperCase()}  /  PRICES`
  if (!rated) return (
    <AppLayout active="products">
      <Header back={`/products/${id}`} breadcrumb={crumb} title="Prices" subtitle="How premiums are found for this product." />
      <Panel className="mt-6 flex max-w-[756px] flex-col gap-4">
        <div className="flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#eef3ff] text-blue"><Icon name="edit" size={18} /></span>
          <div className="flex flex-col gap-1.5">
            <p className="text-[16px] font-bold text-ink">Premiums are typed in at quotation time</p>
            <p className="text-[13px] leading-5 font-medium text-muted">This product is priced by manual entry, so it needs no price table. When you make a quotation, you type the premium from the insurer’s quote or portal.</p>
            <p className="text-[13px] leading-5 font-medium text-muted">Use a rate table instead if you have the insurer’s premium chart: quotations then work out the premium by age, sum insured and the other factors.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pl-[60px]">
          <SmallButton variant="navy" icon="quote" to="/quotations/new">New quotation</SmallButton>
          {p.kind === 'OWN' && <SmallButton variant="outline" icon="edit" to={`/products/${id}/edit`}>Switch to a rate table</SmallButton>}
        </div>
      </Panel>
    </AppLayout>
  )
  const download = () => {
    const blob = new Blob([tpl.data.csv], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${p.code}-rate-table.csv`; a.click()
  }
  return (
    <AppLayout active="products">
      <Header back={`/products/${id}`} breadcrumb={crumb} title="My price versions" subtitle="Your premiums for this product. A version applies from its date; older quotations keep the price they used."
        actions={<><HeadButton variant="white" icon="download" disabled={!tpl.data} onClick={download}>Rate table template</HeadButton><HeadButton icon="plus" onClick={() => setAdd(true)}>Add price version</HeadButton></>} />
      <div className="mt-6 flex items-start gap-6">
        <Panel className="flex w-[756px] flex-col gap-3">
          {(list.data || []).map((v) => (
            <div key={v.id} className="flex items-center gap-3 border-t border-line pt-3 text-[13px] first:border-0 first:pt-0">
              <span className="w-[60px] font-bold text-ink">{v.name}</span>
              <span className="flex-1 font-medium text-muted">From {fmtDate(isoDay(v.effectiveFrom))}{v.effectiveTo ? ` to ${fmtDate(isoDay(v.effectiveTo))}` : ''} · {v.rowCount} rows · tax {v.taxPercent}%{v.sourceNote ? ` · ${v.sourceNote}` : ''}</span>
              <StatusChip tone={v.status === 'CURRENT' ? 'green' : v.status === 'SCHEDULED' ? 'sky' : 'neutral'}>{label(v.status)}</StatusChip>
              {v.status === 'SCHEDULED' && <SmallButton variant="danger" disabled={busy} onClick={() => act(() => api.products.cancelPrice(id, v.id), { invalidates: ['product'] })}>Cancel</SmallButton>}
            </div>
          ))}
          {list.data && !list.data.length && <p className="text-[13px] font-medium text-muted">No price versions yet. Download the template, fill in base premiums, then add a version.</p>}
          {list.error && <ErrorNote error={list.error} />}
        </Panel>
        <Panel className="flex w-[400px] flex-col gap-2">
          <PanelHead title="Rate table columns" />
          {(tpl.data?.factors || []).map((f) => <p key={f.key} className="text-[13px] text-ink"><b>{f.key}</b> <span className="text-muted">· {f.name} · {(f.choices || []).slice(0, 6).join(', ')}</span></p>)}
          <p className="text-[13px] text-ink"><b>base_premium</b> <span className="text-muted">· before tax, in ₹</span></p>
          {ref.data?.length > 0 && <p className="mt-2 text-[12px] font-medium text-muted">SkyUp has {ref.data.length} reference price version{ref.data.length === 1 ? '' : 's'} for this product.</p>}
          <ErrorNote error={tpl.error} />
        </Panel>
      </div>
      {add && <AddPriceDialog id={id} addOns={p.publishedVersion?.data?.addOns ?? []} tax={p.publishedVersion?.data?.taxPercent ?? 18} onClose={() => setAdd(false)} />}
    </AppLayout>
  )
}
function AddPriceDialog({ id, addOns, tax, onClose }) {
  const [f, setF] = useState({ effectiveFrom: '', taxPercent: tax, csv: '', sourceNote: '' })
  const [riders, setRiders] = useState(Object.fromEntries(addOns.map((a) => [a.name, ''])))
  const [check, setCheck] = useState(null)
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }))
  const { act, busy, error, fieldErrors: fe } = useAct()
  const readFile = (file) => file.text().then((t) => { set('csv')(t); setCheck(null) })
  const runCheck = () => act(() => api.products.checkPrice(id, { csv: f.csv }), { quiet: true, success: 'Rate table checked.', onDone: (r) => setCheck(r.data) })
  const save = () => act(() => api.products.addPrice(id, { effectiveFrom: dmy(f.effectiveFrom), taxPercent: Number(f.taxPercent), csv: f.csv, sourceNote: f.sourceNote || undefined,
    riderPrices: Object.entries(riders).filter(([, v]) => v !== '').map(([name, value]) => ({ name, value: Number(value) })) }), { invalidates: ['product'], onDone: onClose, quiet: true })
  return (
    <ActionDialog title="Add price version" body="Upload the filled rate table (CSV). It is checked before saving." confirm="Save price version" busy={busy} error={error} disabled={!f.csv || !f.effectiveFrom} onConfirm={save} onClose={onClose} width={640}>
      <div className="flex gap-3"><Field label="Effective from *" type="date" value={f.effectiveFrom} onChange={set('effectiveFrom')} error={fe.effectiveFrom} /><Field label="Tax % *" type="number" value={f.taxPercent} onChange={set('taxPercent')} error={fe.taxPercent} /></div>
      <label className="flex h-[50px] cursor-pointer items-center gap-2.5 rounded-[16px] bg-panel px-4 text-[13px] font-semibold text-ink"><Icon name={f.csv ? 'check' : 'folder'} size={16} />{f.csv ? `${f.csv.trim().split('\n').length - 1} rows loaded` : 'Choose rate table CSV'}<input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} /></label>
      {fe.csv && <span className="text-[12px] font-medium text-[#b4323c]">{fe.csv}</span>}
      {f.csv && <SmallButton variant="outline" className="self-start" disabled={busy} onClick={runCheck}>Check rate table</SmallButton>}
      {check && <p className="text-[12px] font-semibold text-[#127650]">{check.message ?? `${check.rows ?? check.rowCount ?? ''} rows OK`}</p>}
      {addOns.length > 0 && <div className="grid grid-cols-2 gap-3">{addOns.map((a) => <Field key={a.name} label={`${a.name} (₹)`} type="number" value={riders[a.name]} onChange={(v) => setRiders({ ...riders, [a.name]: v })} />)}</div>}
      <Field label="Source note" value={f.sourceNote} onChange={set('sourceNote')} placeholder="e.g. Insurer rate card Nov 2026" />
    </ActionDialog>
  )
}

/* ═════════════ 10b · Compare variants ═════════════ */
export function LiveCompareVariants() {
  const { id } = useParams()
  const q = useQuery(['product', id], () => api.products.get(id))
  const rows = useMemo(() => q.data?.features ?? [], [q.data])
  if (q.error) return <ErrorPanel active="products" error={q.error} back="/products" />
  if (!q.data) return <LoadingPanel active="products" />
  const p = q.data
  const vs = p.variants ?? []
  const show = (v, key) => {
    const x = v.features?.[key] ?? p.publishedVersion?.data?.features?.[key]
    if (x == null) return '—'
    if (x.notStated) return 'Not stated'
    const val = typeof x === 'object' ? x.value : x
    const text = val === true ? 'Yes' : val === false ? 'No' : val == null ? (x?.cover === 'NOT_COVERED' ? 'No' : '—') : String(val)
    // Q163: say when a feature is an optional cover or not covered
    return x?.cover === 'ADD_ON' ? `${text === '—' ? 'Available' : text} (optional cover)` : x?.cover === 'NOT_COVERED' && text !== 'No' ? `${text} (not covered)` : text
  }
  const differs = (key) => new Set(vs.map((v) => show(v, key))).size > 1
  return (
    <AppLayout active="products">
      <Header back={`/products/${id}`} breadcrumb={`CATALOGUE  /  PRODUCTS  /  ${(p.publishedVersion?.data?.name ?? p.code).toUpperCase()}`} title="Compare variants" subtitle="Rows that differ between variants are highlighted." actions={<HeadButton variant="white" icon="arrow" to={`/products/${id}`}>Back to product</HeadButton>} />
      <Panel className="mt-6 overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead><tr><th className="w-[260px] py-2 text-left font-semibold text-muted">Feature</th>{vs.map((v) => <th key={v.id ?? v.name} className="py-2 text-left font-bold text-ink">{v.name}<div className="text-[11px] font-medium text-muted">{v.sumInsuredMin ? `${fmtMoney(v.sumInsuredMin)}–${fmtMoney(v.sumInsuredMax)}` : ''}</div></th>)}</tr></thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.key} className={cx('border-t border-line', differs(f.key) && 'bg-[#f3f7ff]')}>
                <td className="py-2.5 pr-3 font-semibold text-ink">{f.name ?? f.label ?? f.key}</td>
                {vs.map((v) => <td key={(v.id ?? v.name) + f.key} className="py-2.5 pr-3 text-ink">{show(v, f.key)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {vs.length < 2 && <p className="mt-3 text-[13px] font-medium text-muted">This product has a single variant.</p>}
      </Panel>
    </AppLayout>
  )
}


/**
 * Everything read from the brochure, in one sheet (client request, Nov 2026): opens by itself when the reading is
 * done. "Use these details" fills the Product, Variants and Features steps; every value can still be changed there.
 */
function FetchedSheet({ job, features, brochureName, onUse, onClose }) {
  const [busy, setBusy] = useState(false)
  const DETAIL = { name: 'Product name', uin: 'IRDAI product UIN', launchDate: 'Launch date', adultMin: 'Adult entry age from', adultMax: 'Adult entry age to', policyTerms: 'Policy terms (years)', sumInsuredOptions: 'Sum insured options (₹)', gracePeriodDays: 'Grace period (days)' }
  const details = (job.details ?? []).filter((x) => x.value)
  const rows = job.rows ?? []
  const byKey = new Map(rows.map((x) => [x.key, x]))
  const found = rows.filter((x) => x.found).length
  const variants = (job.variants ?? []).map((v) => v.value ?? v.label).filter(Boolean)
  const extra = (job.suggestions ?? []).filter((x) => x.value)
  const Row = ({ label, value, page, muted }) => (
    <div className="flex items-start gap-3 border-b border-line py-2.5 last:border-b-0">
      <span className="w-[42%] shrink-0 text-[13px] font-medium text-muted">{label}</span>
      <span className={cx('flex-1 text-[13px] font-semibold break-words', muted ? 'text-muted' : 'text-ink')}>{value}</span>
      {page != null && <span className="shrink-0 rounded-[10px] bg-panel px-2 py-0.5 text-[11px] font-semibold text-muted">p. {page}</span>}
    </div>
  )
  const Section = ({ title, sub, children }) => (
    <div className="flex flex-col">
      <div className="mb-1 flex items-baseline gap-2"><p className="text-[14px] font-bold text-ink">{title}</p>{sub && <span className="text-[12px] font-medium text-muted">{sub}</span>}</div>
      <div className="rounded-[16px] bg-[#fafbfd] px-3.5">{children}</div>
    </div>
  )
  const show = (v) => (v === 'Yes' || v === 'No' ? v : String(v))
  return (
    <ActionDialog title="Fetched from the brochure" icon="sparkle" width={720} confirm="Use these details" busy={busy}
      body={`${brochureName || 'The brochure'}: ${details.length} product details, ${variants.length} variant${variants.length === 1 ? '' : 's'} and ${found} of ${features.length} features. Check them here; you can change any value in the next steps.`}
      onConfirm={async () => { setBusy(true); try { await onUse() } finally { setBusy(false) } }} onClose={onClose}>
      <div className="flex max-h-[56vh] flex-col gap-4 overflow-y-auto pr-1">
        <Section title="Product details">
          {details.length ? details.map((x) => <Row key={x.key} label={DETAIL[x.key] ?? x.label ?? x.key} value={show(x.value)} page={x.page} />) : <Row label="Nothing found" value="Type the details in the next step" muted />}
        </Section>
        <Section title="Variants" sub={variants.length ? `${variants.length} found` : null}>
          {variants.length ? <Row label="Names" value={variants.join(', ')} /> : <Row label="None found" value="The product gets one Standard variant; add others in the Variants step" muted />}
        </Section>
        <Section title="Features" sub={`${found} of ${features.length} found`}>
          {features.map((f) => {
            const x = byKey.get(f.key)
            return <Row key={f.key} label={f.name} value={x?.found ? `${show(x.value)}${x.cover && COVER_TAG[x.cover] ? ` · ${COVER_TAG[x.cover]}` : ''}${x.check ? ' · Check this value' : ''}` : 'Not in the brochure'} page={x?.found ? x.page : null} muted={!x?.found} />
          })}
        </Section>
        {extra.length > 0 && (
          <Section title="Other benefits found" sub="added as your own features">
            {extra.map((x) => <Row key={x.key} label={x.label ?? x.key} value={show(x.value)} page={x.page} />)}
          </Section>
        )}
      </div>
    </ActionDialog>
  )
}