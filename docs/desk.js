'use strict'
const $ = (s) => document.querySelector(s)
const all = (s) => Array.from(document.querySelectorAll(s))
const make = (tag, text, cls) => {
  const el = document.createElement(tag)
  if (text !== undefined) el.textContent = text
  if (cls) el.className = cls
  return el
}
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'ico')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', 'icons.svg#' + name)
  svg.append(use)
  return svg
}
all('[data-icon]').forEach((el) => el.replaceWith(icon(el.dataset.icon)))
const demo = document.documentElement.dataset.mode === 'demo'
const titles = {
  overview: 'Overview',
  composer: 'Composer',
  queue: 'Queue',
  history: 'History',
  account: 'Account',
  limits: 'Usage & limits',
}
const demoData = { jobs: [], live: false, oauthReady: false }
let data,
  proof,
  imageURL,
  month = new Date(),
  slot = crypto.randomUUID(),
  busy = false
const dayMS = 86400000
const friendly = (timestamp) =>
  new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const pad = (v) => String(v).padStart(2, '0')
const localDate = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
const dateTime = (d) => localDate(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
const active = () => data?.expires > Date.now() + 60000
const unresolved = (j) => ['rejected', 'unknown', 'sending'].includes(j.status)
const queued = () => data.jobs.filter((j) => j.status === 'queued').sort((a, b) => a.due - b.due)
async function call(action, body = {}, key) {
  if (demo) throw Error('The demo cannot call the API.')
  const headers = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = 'Bearer ' + key
  const response = await fetch('/api/desk?action=' + action, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
  })
  const json = await response
    .json()
    .catch(() => ({ error: 'Check your deployment settings and try again.' }))
  if (!response.ok)
    throw Object.assign(Error(json.error || 'Request failed'), { status: response.status })
  return json
}
function clearError() {
  $('#error').textContent = $('#gateError').textContent = ''
}
async function attempt(fn) {
  if (busy) return
  busy = true
  clearError()
  try {
    await fn()
  } catch (e) {
    if (e.status === 401 && !demo) {
      $('#app').hidden = true
      $('#gate').hidden = false
    }
    const target = $('#gate').hidden ? $('#error') : $('#gateError')
    target.textContent = e.message
    target.scrollIntoView({ block: 'nearest' })
  } finally {
    busy = false
    $('#wait').hidden = true
  }
}
function closeRail() {
  $('body').classList.remove('open')
  $('#veil').hidden = true
  $('#toggle').setAttribute('aria-expanded', 'false')
}
$('#toggle').onclick = () => {
  document.body.classList.add('open')
  $('#veil').hidden = false
  $('#toggle').setAttribute('aria-expanded', 'true')
  $('#rail .brand').focus()
}
$('#veil').onclick = closeRail
$('#rail').onclick = (event) => {
  if (event.target.closest('a')) closeRail()
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeRail()
})
function route() {
  let view = location.hash.substring(1)
  if (view === 'connect') view = 'account'
  if (!Object.hasOwn(titles, view)) view = 'overview'
  closeRail()
  for (const id of Object.keys(titles)) $('#' + id).hidden = id !== view
  $('#title').textContent = titles[view]
  $('#new').hidden = view === 'composer' || view === 'overview'
  document.title = titles[view] + ' · Profile Desk'
  all('nav a').forEach((a) => {
    if (a.hash === '#' + view) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  if (view === 'composer') updatePreview()
  if (view === 'queue' && data) renderLists()
}
window.addEventListener('hashchange', () => {
  clearError()
  route()
  window.scrollTo(0, 0)
})
function renderCalendar() {
  const grid = $('#calendar'),
    today = new Date(),
    year = month.getFullYear(),
    m = month.getMonth()
  const offset = (new Date(year, m, 1).getDay() + 6) % 7
  $('#month').textContent = month.toLocaleDateString('en', { month: 'long', year: 'numeric' })
  grid.replaceChildren()
  for (const label of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    grid.append(make('div', label, 'weekday'))
  const cells = Math.ceil((new Date(year, m + 1, 0).getDate() + offset) / 7) * 7
  const byDate = new Map()
  for (const j of data.jobs) {
    if (j.status === 'cancelled') continue
    const key = localDate(new Date(j.due))
    if (!byDate.has(key) || unresolved(j)) byDate.set(key, j)
  }
  for (let i = 0; i < cells; i++) {
    const date = new Date(year, m, i - offset + 1)
    const key = localDate(date),
      job = byDate.get(key)
    const button = make('button', date.getDate())
    if (date.getMonth() !== m) button.classList.add('other')
    if (key === localDate(today)) {
      button.classList.add('now')
      button.setAttribute('aria-current', 'date')
    }
    const future = key >= localDate(today) && +date < Date.now() + 90 * dayMS
    if (job) button.classList.add('has', unresolved(job) ? 'is-review' : 'is-' + job.status)
    button.title = key + ' · ' + (job ? job.status : future ? 'Compose for this day' : 'View history')
    button.setAttribute('aria-label', button.title)
    button.onclick = () => {
      if (job || !future) {
        location.hash = job?.status === 'queued' ? 'queue' : 'history'
        return
      }
      date.setHours(10, 0, 0, 0)
      $('#due').value = date > Date.now() && +date < Date.now() + 90 * dayMS ? dateTime(date) : ''
      updatePreview()
      location.hash = 'composer'
    }
    grid.append(button)
  }
  $('#prev').disabled = year <= 1900
  $('#next').disabled = year >= 2200
}
$('#today').onclick = () => {
  month = new Date()
  renderCalendar()
}
for (const [id, delta] of [
  ['#prev', -1],
  ['#next', 1],
])
  $(id).onclick = () => {
    month = new Date(month.getFullYear(), month.getMonth() + delta, 1)
    renderCalendar()
  }
function empty(container, history = false) {
  const box = make('div', undefined, 'empty')
  const art = make('div', undefined, 'emptyArt'),
    page = make('div')
  page.append(icon(history ? 'history' : 'send'))
  art.append(page)
  const link = make('a', 'Compose post', 'button')
  link.href = '#composer'
  link.prepend(icon('plus'))
  box.append(
    art,
    make('h2', history ? 'No history yet' : 'Your queue is clear'),
    make(
      'p',
      history
        ? 'Completed and cancelled items appear here.'
        : demo
          ? 'Try a sample post and add it to your demo queue.'
          : 'Posts you queue will appear here in order of delivery.',
    ),
    link,
  )
  container.replaceChildren(box)
}
function addAction(parent, label, fn) {
  const b = make('button', label, 'mini')
  b.onclick = () => attempt(fn)
  parent.append(b)
}
function renderLists() {
  const waiting = queued(),
    history = data.jobs.filter((j) => j.status !== 'queued')
  function list(el, jobs, short = false, isHistory = false) {
    el.replaceChildren()
    if (!jobs.length) return empty(el, isHistory)
    for (const job of jobs) {
      const row = make('div', undefined, 'entry is-' + (unresolved(job) ? 'review' : job.status))
      const top = make('div', undefined, 'flex apart')
      top.append(
        make(
          'strong',
          job.caption
            ? job.caption.length > 68
              ? job.caption.slice(0, 68) + '…'
              : job.caption
            : job.id,
        ),
        make('span', job.status, 'state'),
      )
      row.append(top, make('small', friendly(job.due) + (job.urn ? ' · ' + job.urn : '')))
      if (short) {
        el.append(row)
        continue
      }
      const actions = make('div', undefined, 'flex actions')
      if (job.status === 'queued' && !demo && data.live && active() && job.due <= Date.now()) {
        addAction(actions, 'Publish now', async () => {
          if (!confirm('Publish ' + job.id + ' publicly on ' + data.name + '’s LinkedIn profile now?'))
            return
          const result = await call('run', { id: job.id })
          await refresh()
          if (result.status !== 'published' || !result.urn)
            throw Error('Delivery unconfirmed. Check history before trying again.')
        })
      }
      const states =
        job.status === 'queued'
          ? ['cancelled']
          : unresolved(job)
            ? ['published', 'queued', 'cancelled']
            : []
      for (const state of states)
        addAction(actions, state === 'cancelled' ? 'Cancel' : 'Mark ' + state, async () => {
          if (
            !demo &&
            !confirm(
              'Confirm ' +
                state +
                ' for ' +
                job.id +
                '? Check LinkedIn activity first. Requeueing may duplicate a post.',
            )
          )
            return
          if (demo) job.status = state
          else await call('resolve', { id: job.id, status: state, confirmed: true })
          await refresh()
        })
      if (actions.children.length) row.append(actions)
      el.append(row)
    }
  }
  list($('#upcoming'), waiting.slice(0, 3), true)
  list($('#queueList'), waiting)
  list($('#historyList'), history, false, true)
}
async function refresh() {
  try {
    data = demo ? demoData : await call('status')
  } catch (e) {
    $('#app').hidden = true
    $('#gate').hidden = false
    if (e.status === 401) return
    throw e
  }
  $('#app').hidden = false
  $('#gate').hidden = true
  const member = data.name || (demo ? 'Demo profile' : 'Personal profile')
  const initials = member
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase()
  all('.avatar').forEach((el) => (el.textContent = initials))
  all('.personName').forEach((el) => (el.textContent = member))
  const seconds = data.expires - Date.now(),
    days = Math.max(0, Math.ceil(seconds / dayMS))
  const ok = active()
  $('#memberType').textContent = demo ? 'Local preview' : ok ? 'Personal profile' : 'Disconnected'
  $('#lock').hidden = demo
  $('#mode').textContent = demo ? 'Demo mode' : data.live ? 'Live mode' : 'Publishing locked'
  $('.pill').classList.toggle('live', data.live)
  $('#linked').textContent = demo
    ? 'LinkedIn playground'
    : ok
      ? 'LinkedIn connected'
      : 'Personal LinkedIn'
  const greeting = demo
    ? 'Your publishing desk'
    : data.name
      ? 'Welcome back, ' + member.split(' ')[0]
      : 'Your publishing desk'
  $('#greeting').replaceChildren(greeting, make('span', '.'))
  $('#subhead').textContent = demo
    ? 'Draft a post, preview it and test the queue. Everything stays in this tab.'
    : !ok
      ? 'Connect your LinkedIn profile to finish setting up your workspace.'
      : days <= 7
        ? 'Your access expires soon. Reconnect LinkedIn to keep publishing.'
        : data.live
          ? 'Plan your next post and review upcoming deliveries.'
          : 'Draft and preview freely. Live publishing is locked.'
  $('#heroLink').textContent = demo ? 'Get started' : ok ? 'View account' : 'Connect LinkedIn'
  $('#heroLink').append(icon('arrow-right'))
  $('#badge').textContent = $('#queued').textContent = queued().length
  $('#review').textContent = data.jobs.filter(unresolved).length
  $('#published').textContent = data.jobs.filter((j) => j.status === 'published').length
  $('#days').textContent = demo ? 'Demo' : ok ? days + 'd' : data.name ? 'Expired' : 'Offline'
  $('#who').textContent = demo ? 'Try it in this browser' : data.name || 'No profile connected'
  $('#expiry').textContent = demo
    ? 'No sign-in or credentials needed'
    : data.expires
      ? 'Access expires ' + friendly(data.expires) + (days <= 7 ? ' · Reconnect soon' : '')
      : 'Waiting for a personal profile'
  $('#accountNote').textContent = demo
    ? 'This demo clears on reload. To connect a real profile, create a private deployment with your own storage, keys and LinkedIn developer app.'
    : !data.oauthReady
      ? 'Complete the setup guide and add your own LinkedIn application credentials before connecting.'
      : 'Check the account on the consent screen. Your first connection permanently pins the member ID for this store. Disconnect removes the token but keeps the member ID.'
  $('#connect').hidden = demo || !data.oauthReady
  $('#connect').textContent = data.name ? 'Reconnect LinkedIn' : 'Connect LinkedIn'
  $('#disconnect').hidden = !data.name
  $('#composerNote').textContent = demo
    ? 'Only you can see this draft. Demo items disappear on reload.'
    : 'Preview your personal LinkedIn post. Checking the preview never sends it.'
  $('#queueNote').textContent = demo
    ? 'This temporary queue cannot send to LinkedIn. Refresh the page to reset it.'
    : 'A due time prevents early sending. Use a scheduler or publish manually once due. Refresh to check current status.'
  $('#limitMode').textContent = demo
    ? 'Demo only. Text, images and mock queue items stay in memory in this tab. Reload to clear. There is no LinkedIn connection.'
    : data.live
      ? 'Live publishing is enabled. Every delivery is public. Review before sending.'
      : 'Live publishing is locked. You can preview text and images. The API rejects queue and run requests.'
  $('#sample').hidden = !demo
  $('#save').hidden = !(demo || (data.live && ok))
  $('#save').textContent = demo ? 'Add to demo queue' : 'Queue post'
  renderCalendar()
  renderLists()
  route()
}
$('#login').onsubmit = (e) => {
  e.preventDefault()
  const key = $('#key').value
  $('#key').value = ''
  attempt(async () => {
    await call('login', {}, key)
    await refresh()
  })
}
const hex = (a) => Array.from(new Uint8Array(a), (b) => b.toString(16).padStart(2, '0')).join('')
$('#pair').ontoggle = () =>
  attempt(async () => {
    if (!$('#pair').open) return
    proof = hex(crypto.getRandomValues(new Uint8Array(32)))
    $('#digest').textContent = hex(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof)),
    )
  })
$('#finish').onclick = () =>
  attempt(async () => {
    await call('login', { proof })
    proof = undefined
    await refresh()
  })
$('#refresh').onclick = () => attempt(refresh)
$('#lock').onclick = () =>
  attempt(async () => {
    await call('logout')
    location.replace('./')
  })
$('#connect').onclick = () => attempt(async () => location.assign((await call('connect')).url))
$('#disconnect').onclick = () =>
  attempt(async () => {
    if (confirm('Remove stored LinkedIn access? Queued jobs and the member lock will remain.')) {
      await call('disconnect')
      await refresh()
    }
  })
function updatePreview() {
  const caption = $('#caption').value
  $('#copy').textContent = caption || 'Your text will appear here as you write.'
  $('#chars').textContent = caption.length.toLocaleString('en') + ' / 3,000'
  $('#photo').alt = $('#alt').value
  $('#byTime').textContent = $('#due').value
    ? friendly(new Date($('#due').value))
    : 'Personal profile · Public'
  $('#result').textContent = ''
}
function resetImage() {
  if (imageURL) URL.revokeObjectURL(imageURL)
  imageURL = undefined
  $('#photo').removeAttribute('src')
  $('#image').value = $('#alt').value = ''
  $('#alt').required = false
  $('#altLabel').hidden = $('#photo').hidden = $('#remove').hidden = true
  $('#fileLabel').textContent = 'Add image'
  updatePreview()
}
$('#remove').onclick = resetImage
$('#sample').onclick = () => {
  if ($('#caption').value && !confirm('Replace the draft text with the sample?')) return
  $('#caption').value =
    'A small habit that changed how I work:\n\nBefore starting a project, I write down one thing the finished version should make easier for someone else.\n\nWhat’s your first step?'
  updatePreview()
}
$('#image').onchange = async () => {
  const file = $('#image').files[0]
  if (!file) return resetImage()
  $('#photo').hidden = true
  $('#alt').value = ''
  clearError()
  if (imageURL) URL.revokeObjectURL(imageURL)
  const url = URL.createObjectURL(file)
  imageURL = url
  try {
    if (file.size > 3000000 || !['image/png', 'image/jpeg'].includes(file.type)) throw Error()
    const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    if (!(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) && hex(bytes) !== '89504e470d0a1a0a')
      throw Error()
    const photo = $('#photo')
    photo.src = url
    await photo.decode()
    if (url !== imageURL) return
    if (photo.naturalHeight * photo.naturalWidth > 24000000) throw Error()
    $('#alt').required = true
    $('#altLabel').hidden = photo.hidden = $('#remove').hidden = false
    $('#fileLabel').textContent = file.name
    updatePreview()
  } catch {
    if (imageURL !== url) return
    resetImage()
    $('#error').textContent = 'Choose a valid JPEG or PNG up to 3 MB and 24 megapixels.'
  }
}
$('#editor').oninput = updatePreview
async function submit(save) {
  if (!$('#editor').reportValidity()) return
  const form = { id: slot, caption: $('#caption').value },
    file = $('#image').files[0]
  const stamp = $('#due').value
  if (!form.caption.trim()) throw Error('Add some post text first.')
  if (stamp) {
    form.due = new Date(stamp).getTime()
    if (!(form.due > Date.now() && form.due < Date.now() + 90 * dayMS))
      throw Error('Choose a future time less than 90 days from now.')
  }
  if (file) {
    form.alt = $('#alt').value.trim()
    if (!form.alt || $('#photo').hidden || !imageURL)
      throw Error('Check the image and add an image description.')
    form.image = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = () => reject(Error('Cannot read image'))
      reader.readAsDataURL(file)
    })
  }
  if (demo) {
    const fingerprint = hex(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(
          JSON.stringify([form.caption.trim().normalize('NFC').replace(/\r\n?/g, '\n'), form.image]),
        ),
      ),
    )
    if (data.jobs.some((j) => j.fingerprint === fingerprint))
      throw Error('Duplicate detected. This content is already in your demo history or queue.')
    if (save)
      data.jobs.unshift({
        id: slot,
        caption: form.caption,
        due: form.due || Date.now(),
        status: 'queued',
        fingerprint,
      })
  } else {
    const preview = await call('preview', form)
    if (preview.duplicate || preview.id !== form.id)
      throw Error('Duplicate detected. Review your queue and history.')
    if (save) {
      if (!data.live || !active()) throw Error('Check your connection and publishing status.')
      if (
        !confirm(
          'Queue this public post for ' + data.name + '? A connected scheduler may publish it when due.',
        )
      )
        return
      const result = await call('queue', form)
      if (result.id !== form.id || result.status !== 'queued')
        throw Error('Check the existing job before continuing.')
    }
  }
  if (!save) {
    $('#result').textContent =
      'Preview valid' +
      (file ? ' · Image checked' : ' · Text only') +
      (form.due ? ' · ' + friendly(form.due) : '') +
      ' · Nothing queued or sent.'
    return
  }
  slot = crypto.randomUUID()
  $('#editor').reset()
  resetImage()
  await refresh()
  location.hash = 'queue'
}
$('#editor').onsubmit = (e) => {
  e.preventDefault()
  attempt(() => submit(false))
}
$('#save').onclick = () => attempt(() => submit(true))
attempt(refresh)
