// Brain Byte: memorise the number, type it back, and it grows by one digit.
// Same rules as the 2018 original: 3 lives, a wrong digit costs a life and shows the number again,
// Peek shows it again but restarts your input, Classic has 5 minutes and Untimed has no clock.
(() => {
  const RECORD = { classic: 14, untimed: 19 } // the maker's own records from the original game
  const CLASSIC_SECONDS = 300
  const START_LEN = 2
  const LIVES = 3

  const $ = (id) => document.getElementById(id)
  const home = $('home')
  const game = $('game')
  const digitsEl = $('digits')
  const panel = $('panel')
  const hint = $('hint')
  const lenEl = $('len')
  const scoreEl = $('score')
  const livesEl = $('lives')
  const clockEl = $('clock')
  const clockLabel = $('clockLabel')
  const timebar = $('timebar')
  const toastEl = $('toast')
  const over = $('over')

  const best = JSON.parse(localStorage.getItem('rmn-best') || '{"classic":0,"untimed":0}')
  let soundOn = localStorage.getItem('rmn-sound') !== 'off'

  // ---------- Hall of Fame: top 10 per mode, kept on this device ----------
  const HOF_SIZE = 10
  const AVG = 7 // the average human: a reference row on the board, not a real player
  const hof = (() => {
    try { const h = JSON.parse(localStorage.getItem('rmn-hof')); if (h && h.classic && h.untimed) return h } catch (e) { /* fresh */ }
    const today = new Date().toISOString().slice(0, 10)
    return {
      classic: [{ name: 'FRV', score: RECORD.classic, date: '2018-10-31', maker: true }],
      untimed: [{ name: 'FRV', score: RECORD.untimed, date: '2018-10-31', maker: true }],
      _seeded: today
    }
  })()
  const saveHof = () => localStorage.setItem('rmn-hof', JSON.stringify(hof))
  let hofTab = 'classic'
  const rankFor = (m, sc) => {
    if (sc <= 0) return 0
    const i = hof[m].findIndex((e) => sc > e.score)
    const r = i === -1 ? hof[m].length + 1 : i + 1
    return r <= HOF_SIZE ? r : 0
  }
  const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : String(r).padStart(2, '0'))
  const row = (e, r, mine) =>
    `<li class="${mine ? 'mine' : ''}${e.maker ? ' maker' : ''}"><span class="rk${r <= 3 ? ' medal' : ''}">${medal(r)}</span><span class="nm">${e.name}</span>` +
    `<span class="tag">${e.maker ? 'maker' : mine ? 'you' : ''}</span><span class="sc">${e.score}</span></li>`
  const avgRow = () =>
    `<li class="avg"><span class="rk">~</span><span class="nm">AVG</span><span class="tag">avg human</span><span class="sc">${AVG}</span></li>`

  function renderHof() {
    const list = hof[hofTab]
    const rows = list.map((e, i) => row(e, i + 1, false))
    for (let i = list.length; i < HOF_SIZE; i++) rows.push(`<li class="empty"><span class="rk${i < 3 ? ' medal' : ''}">${medal(i + 1)}</span><span class="nm">---</span><span class="tag"></span><span class="sc">--</span></li>`)
    // the average human sits below everyone who scored 7 or more
    const at = list.filter((e) => e.score >= AVG).length
    rows.splice(at, 0, avgRow())
    $('hofList').innerHTML = rows.join('')
    document.querySelectorAll('[data-hof]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.hof === hofTab)))
  }

  // initials entry: three arcade letter slots
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let initials = (localStorage.getItem('rmn-initials') || 'AAA').split('')
  let slot = 0
  let entryOpen = false
  function renderSlots() {
    $('slots').innerHTML = initials.map((ch, i) => `
      <div class="slot${i === slot ? ' on' : ''}" data-slot="${i}">
        <button data-up="${i}" aria-label="Next letter">▲</button>
        <b>${ch}</b>
        <button data-down="${i}" aria-label="Previous letter">▼</button>
      </div>`).join('')
  }
  function spin(i, d) {
    const k = (LETTERS.indexOf(initials[i]) + d + 26) % 26
    initials[i] = LETTERS[k]
    slot = i
    tone(500 + k * 12, 0.04, 'square', 0.03)
    renderSlots()
  }

  let mode = 'classic'
  let len, number, pos, lives, showing, startedAt, timerId, running

  // ---------- sound ----------
  let ctx
  function tone(freq, dur = 0.08, type = 'sine', vol = 0.06, when = 0) {
    if (!soundOn) return
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)()
      const t = ctx.currentTime + when
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = type
      o.frequency.value = freq
      g.gain.setValueAtTime(vol, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
      o.connect(g).connect(ctx.destination)
      o.start(t)
      o.stop(t + dur + 0.02)
    } catch (e) { /* no audio, no problem */ }
  }
  const sfx = {
    key: () => tone(660, 0.05, 'triangle', 0.05),
    level: () => { tone(523, 0.1, 'triangle', 0.07); tone(659, 0.1, 'triangle', 0.07, 0.09); tone(784, 0.16, 'triangle', 0.07, 0.18) },
    wrong: () => { tone(220, 0.18, 'sawtooth', 0.05); tone(165, 0.22, 'sawtooth', 0.05, 0.1) },
    gold: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.14, 'square', 0.045, i * 0.08)); tone(1568, 0.4, 'triangle', 0.06, 0.42) },
    over: () => { tone(392, 0.15, 'triangle', 0.06); tone(330, 0.15, 'triangle', 0.06, 0.15); tone(262, 0.3, 'triangle', 0.06, 0.3) }
  }
  const buzz = (ms) => { if (navigator.vibrate) navigator.vibrate(ms) }

  // ---------- brain facts (home screen) ----------
  const FACTS = [
    'Most people can hold about 7 digits in their head. Can you beat the average human?',
    'Newer research says working memory holds closer to 4 chunks. The trick is grouping: 194 7… reads as two chunks, not four digits.',
    'A phone number is 10 digits, and almost everyone splits it into 3 chunks to remember it. 10 here counts as hard.',
    'In a 1980 study, a student called S.F. practised about an hour a day for 20 months and went from 7 digits to 79.',
    'Memory athletes recall hundreds of digits in 5 minutes by turning numbers into pictures and placing them along a route they know.',
    'Rajveer Meena recited 70,000 digits of pi from memory in 2015. It took him almost 10 hours, blindfolded.',
    'Sleep helps: the brain replays and strengthens new memories overnight. Play again tomorrow and see.'
  ]
  let factI = Number(localStorage.getItem('rmn-fact') || 0) % FACTS.length
  function renderFact() {
    $('factText').textContent = FACTS[factI]
    $('factNo').textContent = `${factI + 1}/${FACTS.length}`
  }

  // ---------- difficulty tiers and milestones ----------
  const tier = (n) =>
    n >= 20 ? 'legend' : n >= 15 ? 'expert' : n >= 12 ? 'very hard' : n >= 10 ? 'hard' : n >= 8 ? 'above average' : 'warm-up'
  const MILESTONES = {
    7: 'You matched the average human!',
    8: 'Above average. Most people stop at 7.',
    10: 'A whole phone number! Hard mode starts now.',
    12: '12 digits. Very hard from here.',
    15: '15 digits. Memory athlete territory.',
    20: '20 digits. Legend!'
  }

  // ---------- helpers ----------
  const score = () => (len > START_LEN ? len - 1 : 0)
  const newNumber = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('')
  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

  function toast(text, kind = '') {
    toastEl.textContent = text
    toastEl.className = `toast on ${kind}`
    clearTimeout(toast.t)
    toast.t = setTimeout(() => { toastEl.className = 'toast' }, kind === 'gold' ? 2400 : 1500)
  }

  function renderBest() {
    document.querySelectorAll('[data-best]').forEach((el) => { el.textContent = best[el.dataset.best] || 0 })
  }

  function renderLives(lostNow = false) {
    livesEl.innerHTML = ''
    for (let i = 0; i < LIVES; i++) {
      const h = document.createElement('span')
      h.className = 'heart' + (i >= lives ? ' lost' : '') + (lostNow && i === lives ? ' pop' : '')
      h.textContent = '❤️'
      livesEl.appendChild(h)
    }
  }

  function renderDigits(fresh = false) {
    digitsEl.className = 'digits' + (len > 12 ? ' lots' : len > 7 ? ' many' : '')
    digitsEl.innerHTML = ''
    for (let i = 0; i < len; i++) {
      const d = document.createElement('span')
      if (showing) {
        d.className = 'd' + (fresh ? ' show' : '')
        d.style.animationDelay = `${i * 0.04}s`
        d.textContent = number[i]
      } else if (i < pos) {
        d.className = 'd ok'
        d.textContent = number[i]
      } else {
        d.className = 'd slot' + (i === pos ? ' next' : '')
      }
      digitsEl.appendChild(d)
    }
    hint.textContent = showing ? 'Memorise this number' : 'Now type it back'
    const t = tier(len)
    lenEl.innerHTML = showing
      ? `${len} digits · <em class="tier">${t}</em><br>start typing when ready`
      : `<b>${pos} of ${len}</b><span>👁 Forgot it? Tap here to see it again (you'll start over)</span>`
    scoreEl.textContent = score()
    panel.dataset.tier = len >= 15 ? 'expert' : len >= 10 ? 'hard' : ''
  }

  function flash(el, cls, ms = 450) {
    el.classList.remove(cls)
    void el.offsetWidth
    el.classList.add(cls)
    setTimeout(() => el.classList.remove(cls), ms)
  }

  // ---------- clock ----------
  function tick() {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000)
    if (mode === 'classic') {
      const left = Math.max(0, CLASSIC_SECONDS - elapsed)
      clockEl.textContent = fmt(left)
      timebar.firstElementChild.style.width = `${(left / CLASSIC_SECONDS) * 100}%`
      timebar.classList.toggle('low', left <= 30)
      if (left === 0) return end('time')
    } else {
      clockEl.textContent = fmt(elapsed)
    }
  }

  // ---------- game flow ----------
  function start(m) {
    mode = m
    len = START_LEN
    number = newNumber(len)
    pos = 0
    lives = LIVES
    showing = true
    running = true
    $('modeName').textContent = m === 'classic' ? 'Classic' : 'Untimed'
    clockLabel.textContent = m === 'classic' ? 'Time left' : 'Time'
    timebar.hidden = m !== 'classic'
    timebar.classList.remove('low')
    over.hidden = true
    home.hidden = true
    game.hidden = false
    renderLives()
    renderDigits(true)
    startedAt = Date.now()
    clearInterval(timerId)
    tick()
    timerId = setInterval(tick, 250)
  }

  function press(k) {
    if (!running) return
    const btn = document.querySelector(`.keypad [data-k="${k}"]`)
    if (showing) {
      showing = false
      pos = 0
    }
    if (number[pos] === k) {
      pos++
      sfx.key()
      if (btn) flash(btn, 'right', 220)
      if (pos === len) return levelUp()
      renderDigits()
    } else {
      wrong(btn)
    }
  }

  function levelUp() {
    const done = len
    len++
    number = newNumber(len)
    pos = 0
    showing = true
    const record = done === RECORD[mode] ? "You matched the maker's record!" : done === RECORD[mode] + 1 ? 'You beat the maker!' : ''
    const big = record || MILESTONES[done]
    if (big) {
      sfx.gold()
      buzz([30, 40, 30, 40, 80])
      flash(panel, 'gold', 1300)
      toast(`★ ${big}`, 'gold')
    } else {
      sfx.level()
      buzz(20)
      flash(panel, done >= 10 ? 'goldsoft' : 'good', 700)
      toast(`Nice! Now ${len} digits`, 'good')
    }
    renderDigits(true)
  }

  function wrong(btn) {
    lives--
    sfx.wrong()
    buzz([60, 40, 60])
    if (btn) flash(btn, 'wrong', 300)
    flash(panel, 'shake')
    renderLives(true)
    if (lives <= 0) return end('lives')
    toast(lives === 1 ? 'Wrong digit. Last life!' : 'Wrong digit. Here it is again', 'bad')
    showing = true
    pos = 0
    renderDigits(true)
  }

  function peek() {
    if (!running || showing) return
    showing = true
    pos = 0
    renderDigits(true)
    toast('Peek! Start the number over')
  }

  function end(why) {
    running = false
    clearInterval(timerId)
    const s = score()
    const isBest = s > (best[mode] || 0)
    if (isBest) {
      best[mode] = s
      localStorage.setItem('rmn-best', JSON.stringify(best))
    }
    showing = true
    renderDigits()
    sfx.over()
    setTimeout(() => {
      $('overIcon').textContent = isBest && s > 0 ? '🏆' : why === 'time' ? '⏰' : '🧠'
      $('overIcon').dataset.icon = isBest && s > 0 ? 'trophy' : why === 'time' ? 'time' : 'dizzy'
      $('overTitle').textContent = isBest && s > 0 ? 'New best!' : why === 'time' ? "Time's up!" : 'Out of lives'
      $('overSub').textContent =
        s === 0 ? "You haven't got past the first 2 digits yet. Again?"
        : s >= RECORD[mode] ? 'You beat the maker. Legend status.'
        : s >= 15 ? 'Expert level. Memory athletes start around here.'
        : s >= 10 ? 'Past 10 digits, longer than a phone number. Serious memory.'
        : s >= 7 ? 'Above the human average of 7. Nice.'
        : 'Most people top out around 7. Keep going.'
      $('overScore').textContent = s
      $('overBest').textContent = best[mode]
      $('overRecord').textContent = RECORD[mode]
      document.querySelector('.big-score').style.setProperty('--pct', `${Math.min(100, (s / RECORD[mode]) * 100)}%`)
      $('hofMini').hidden = true
      const r = rankFor(mode, s)
      entryOpen = r > 0
      $('entry').hidden = !entryOpen
      $('overIcon').hidden = entryOpen
      if (entryOpen) {
        $('entryRank').textContent = `You're #${r} in ${mode === 'classic' ? 'Classic' : 'Untimed'}`
        slot = 0
        renderSlots()
        sfx.level()
      }
      over.hidden = false
      over.querySelector('.sheet').scrollTop = 0
      ;(entryOpen ? $('saveName') : $('again')).focus({ preventScroll: true })
    }, 550)
  }

  function saveEntry(skip) {
    if (!entryOpen) return
    entryOpen = false
    $('entry').hidden = true
    $('overIcon').hidden = false
    if (skip) return
    const name = initials.join('')
    localStorage.setItem('rmn-initials', name)
    const entry = { name, score: score(), date: new Date().toISOString().slice(0, 10) }
    const list = hof[mode]
    const i = list.findIndex((e) => entry.score > e.score)
    const at = i === -1 ? list.length : i
    list.splice(at, 0, entry)
    list.length = Math.min(list.length, HOF_SIZE)
    saveHof()
    // show the neighbourhood of the new entry
    const from = Math.max(0, Math.min(at - 2, list.length - 5))
    $('hofMini').innerHTML = list.slice(from, from + 5).map((e, k) => row(e, from + k + 1, from + k === at)).join('')
    $('hofMini').hidden = false
    hofTab = mode
    sfx.level()
    $('again').focus({ preventScroll: true })
  }

  function toHome() {
    running = false
    clearInterval(timerId)
    over.hidden = true
    game.hidden = true
    home.hidden = false
    renderBest()
    renderHof()
    history.replaceState(null, '', location.pathname)
  }

  // ---------- wiring ----------
  document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => {
    history.replaceState(null, '', `#${b.dataset.mode}`)
    start(b.dataset.mode)
  }))
  document.querySelectorAll('.keypad [data-k]').forEach((b) =>
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(b.dataset.k) })
  )
  $('peek').addEventListener('click', peek)
  panel.addEventListener('click', peek) // the original let you tap the panel too
  $('back').addEventListener('click', toHome)
  $('toMenu').addEventListener('click', toHome)
  $('again').addEventListener('click', () => { saveEntry(true); start(mode) })
  $('saveName').addEventListener('click', () => saveEntry(false))
  $('skipName').addEventListener('click', () => saveEntry(true))
  $('slots').addEventListener('click', (e) => {
    const up = e.target.closest('[data-up]')
    const down = e.target.closest('[data-down]')
    const sl = e.target.closest('[data-slot]')
    if (up) spin(Number(up.dataset.up), 1)
    else if (down) spin(Number(down.dataset.down), -1)
    else if (sl) { slot = Number(sl.dataset.slot); renderSlots() }
  })
  document.querySelectorAll('[data-hof]').forEach((b) => b.addEventListener('click', () => { hofTab = b.dataset.hof; renderHof() }))
  document.addEventListener('keydown', (e) => {
    if (!entryOpen) return
    const k = e.key
    if (/^[a-zA-Z]$/.test(k)) { initials[slot] = k.toUpperCase(); slot = Math.min(2, slot + 1); renderSlots(); e.preventDefault() }
    else if (k === 'ArrowUp') { spin(slot, 1); e.preventDefault() }
    else if (k === 'ArrowDown') { spin(slot, -1); e.preventDefault() }
    else if (k === 'ArrowLeft' || k === 'Backspace') { slot = Math.max(0, slot - 1); renderSlots(); e.preventDefault() }
    else if (k === 'ArrowRight') { slot = Math.min(2, slot + 1); renderSlots(); e.preventDefault() }
    else if (k === 'Enter') { saveEntry(false); e.preventDefault() }
  })
  const soundBtn = $('sound')
  const renderSound = () => {
    soundBtn.textContent = soundOn ? '🔊' : '🔇'
    soundBtn.setAttribute('aria-pressed', String(soundOn))
    soundBtn.setAttribute('aria-label', soundOn ? 'Sound on' : 'Sound off')
  }
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn
    localStorage.setItem('rmn-sound', soundOn ? 'on' : 'off')
    renderSound()
  })
  document.addEventListener('keydown', (e) => {
    if (game.hidden || !over.hidden) return
    if (/^[0-9]$/.test(e.key)) {
      const b = document.querySelector(`.keypad [data-k="${e.key}"]`)
      if (b) flash(b, 'press', 120)
      press(e.key)
    } else if (e.key === ' ' || e.key.toLowerCase() === 'p') {
      e.preventDefault()
      peek()
    } else if (e.key === 'Escape') {
      toHome()
    }
  })

  $('fact').addEventListener('click', () => {
    factI = (factI + 1) % FACTS.length
    renderFact()
  })
  // a different fact on each visit
  renderFact()
  localStorage.setItem('rmn-fact', String((factI + 1) % FACTS.length))

  renderSound()
  renderBest()
  renderHof()
  if (hof._seeded) { delete hof._seeded; saveHof() }
  // old links (classic.html / untimed.html) land here with #classic or #untimed
  const m = location.hash.slice(1)
  if (m === 'classic' || m === 'untimed') start(m)
})()
