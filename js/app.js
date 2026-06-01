const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const STORAGE_KEY = 'warikan-events';
const CURRENT_EVENT_KEY = 'warikan-current-event-id';

let events = [];
let currentEventId = null;
let isReadOnly = false;
let saveTimer = null;

// --- Tabs ---
$$('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    $$('.tab').forEach(t => t.classList.remove('active'));
    $$('.panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    $(`#panel-${tab.dataset.tab}`).classList.add('active');
    if (tab.dataset.tab === 'events') renderEventList();
    if (tab.dataset.tab === 'detail' && !isReadOnly) scheduleSave();
  });
});

// --- Detail split ---
let members = ['Aさん', 'Bさん', 'Cさん'];
let expenses = [
  { label: '食事代', amount: 9000, payer: 0, split: [0, 1, 2] },
];

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function defaultEventName(fromDate = new Date()) {
  return `${fromDate.getFullYear()}年${fromDate.getMonth() + 1}月${fromDate.getDate()}日`;
}

function formatDisplayDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  return `${y}年${parseInt(m, 10)}月${parseInt(d, 10)}日`;
}

function generateId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `evt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function cloneExpenses(list) {
  return list.map((exp) => ({
    label: exp.label,
    amount: exp.amount,
    payer: exp.payer,
    split: [...exp.split],
  }));
}

function createEventData() {
  const now = new Date();
  return {
    id: generateId(),
    name: defaultEventName(now),
    eventDate: todayISO(),
    createdAt: now.toISOString(),
    members: ['Aさん', 'Bさん', 'Cさん'],
    expenses: [{ label: '食事代', amount: 9000, payer: 0, split: [0, 1, 2] }],
    settlement: null,
  };
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    events = raw ? JSON.parse(raw) : [];
  } catch {
    events = [];
  }
  currentEventId = localStorage.getItem(CURRENT_EVENT_KEY);

  if (events.length === 0) {
    const initial = createEventData();
    events.push(initial);
    currentEventId = initial.id;
    saveToStorage();
  } else if (!currentEventId || !events.find((e) => e.id === currentEventId)) {
    currentEventId = events[0].id;
    saveToStorage();
  }

  loadEventIntoUI(getCurrentEvent(), false);
}

function saveToStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  if (currentEventId) localStorage.setItem(CURRENT_EVENT_KEY, currentEventId);
}

function getCurrentEvent() {
  return events.find((e) => e.id === currentEventId) || null;
}

function getEventTotal(event) {
  return event.expenses.reduce((sum, exp) => {
    const amt = exp.amount || 0;
    return amt > 0 ? sum + amt : sum;
  }, 0);
}

function scheduleSave() {
  if (isReadOnly) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCurrentEvent, 400);
}

function saveCurrentEvent() {
  if (isReadOnly || !currentEventId) return;

  if ($$('.expense-item').length > 0) syncExpensesFromDOM();

  const idx = events.findIndex((e) => e.id === currentEventId);
  if (idx === -1) return;

  const nameEl = $('#event-name');
  const dateEl = $('#event-date');

  events[idx] = {
    ...events[idx],
    name: nameEl?.value.trim() || defaultEventName(new Date(events[idx].createdAt)),
    eventDate: dateEl?.value || events[idx].eventDate,
    members: [...members],
    expenses: cloneExpenses(expenses),
  };

  saveToStorage();
}

function loadEventIntoUI(event, readOnly) {
  if (!event) return;

  isReadOnly = readOnly;
  currentEventId = event.id;
  members = [...event.members];
  expenses = cloneExpenses(event.expenses);

  const panel = $('#panel-detail');
  panel.classList.toggle('detail-readonly', readOnly);

  $('#event-name').value = event.name;
  $('#event-date').value = event.eventDate;

  let banner = $('#readonly-banner');
  if (readOnly) {
    if (!banner) {
      banner = document.createElement('p');
      banner.id = 'readonly-banner';
      banner.className = 'detail-readonly-banner readonly-only';
      banner.textContent = '閲覧モード — 過去の割り勘記録を表示しています';
      $('#event-info-card').before(banner);
    }
  } else if (banner) {
    banner.remove();
  }

  dismissValidationSummary();
  renderMembers();
  renderExpenses();
  updateBalanceChart();

  if (readOnly && event.settlement) {
    renderSettlementResult(event.settlement, event.members);
    $('#result-area').classList.remove('hidden');
  } else if (readOnly) {
    renderSettlementFromData();
    if (expenses.some((e) => (e.amount || 0) > 0)) {
      $('#result-area').classList.remove('hidden');
    } else {
      $('#result-area').classList.add('hidden');
    }
  } else {
    $('#result-area').classList.add('hidden');
  }

  saveToStorage();
}

function renderSettlementFromData() {
  const balances = calculateSettlement();
  const transfers = computeTransfers(balances);
  renderSettlementResult({ balances, transfers }, members);
}

function renderSettlementResult(settlement, memberList) {
  const balances = settlement.balances;
  const transfers = settlement.transfers;

  const balanceList = $('#balance-list');
  balanceList.innerHTML = '';

  balances.forEach((bal, i) => {
    const row = document.createElement('div');
    row.className = 'balance-row ' + (bal > 0 ? 'positive' : bal < 0 ? 'negative' : 'zero');
    const label = bal > 0 ? '受け取り' : bal < 0 ? '支払い' : '精算済';
    const name = memberList[i] || `参加者${i + 1}`;
    row.innerHTML = `
      <span class="name">${name}</span>
      <span class="amount">${label} ¥${Math.abs(bal).toLocaleString()}</span>
    `;
    balanceList.appendChild(row);
  });

  const settlementList = $('#settlement-list');
  settlementList.innerHTML = '';

  if (transfers.length === 0) {
    settlementList.innerHTML = '<div class="settlement-item">精算の必要はありません 🎉</div>';
  } else {
    transfers.forEach((t) => {
      const fromName = typeof t.from === 'number' ? (memberList[t.from] || `参加者${t.from + 1}`) : t.from;
      const toName = typeof t.to === 'number' ? (memberList[t.to] || `参加者${t.to + 1}`) : t.to;
      const item = document.createElement('div');
      item.className = 'settlement-item';
      item.innerHTML = `
        <span>${fromName}</span>
        <span class="arrow">→</span>
        <span>${toName}</span>
        <span class="pay-amount">¥${t.amount.toLocaleString()}</span>
      `;
      settlementList.appendChild(item);
    });
  }
}

function renderEventList() {
  const list = $('#event-list');
  const empty = $('#event-list-empty');
  if (!list) return;

  const sorted = [...events].sort((a, b) => {
    const dateA = a.eventDate || a.createdAt;
    const dateB = b.eventDate || b.createdAt;
    return dateB.localeCompare(dateA);
  });

  if (sorted.length === 0) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = sorted.map((event) => {
    const total = getEventTotal(event);
    const isCurrent = event.id === currentEventId && !isReadOnly;
    return `
      <button type="button" class="event-card" data-event-id="${event.id}">
        <div class="event-card-name">${event.name}${isCurrent ? '（編集中）' : ''}</div>
        <div class="event-card-date">${formatDisplayDate(event.eventDate)}</div>
        <div class="event-card-meta">
          <span class="event-card-tag">${event.members.length}人</span>
          <span class="event-card-tag">${event.expenses.length}項目</span>
          <span class="event-card-tag event-card-tag--total">¥${total.toLocaleString()}</span>
        </div>
      </button>
    `;
  }).join('');

  list.querySelectorAll('.event-card').forEach((card) => {
    card.addEventListener('click', () => {
      openEventDetail(card.dataset.eventId);
    });
  });
}

function openEventDetail(eventId) {
  const event = events.find((e) => e.id === eventId);
  if (!event) return;

  loadEventIntoUI(event, true);

  $$('.tab').forEach((t) => t.classList.remove('active'));
  $$('.panel').forEach((p) => p.classList.remove('active'));
  $('.tab[data-tab="detail"]').classList.add('active');
  $('#panel-detail').classList.add('active');
}

function switchToDetailTab() {
  $$('.tab').forEach((t) => t.classList.remove('active'));
  $$('.panel').forEach((p) => p.classList.remove('active'));
  $('.tab[data-tab="detail"]').classList.add('active');
  $('#panel-detail').classList.add('active');
}

function createAndSetNewEvent() {
  if (!isReadOnly) saveCurrentEvent();

  const event = createEventData();
  events.unshift(event);
  loadEventIntoUI(event, false);
  saveToStorage();
  switchToDetailTab();
}

function renderMembers() {
  const list = $('#members-list');
  list.innerHTML = '';
  members.forEach((name, i) => {
    const row = document.createElement('div');
    row.className = 'member-row';
    row.innerHTML = `
      <input type="text" value="${name}" data-index="${i}" class="member-name">
      ${members.length > 2 ? `<button class="btn-icon btn-remove" data-remove="${i}">✕</button>` : ''}
    `;
    list.appendChild(row);
  });

  list.querySelectorAll('.member-name').forEach(input => {
    input.addEventListener('input', (e) => {
      members[+e.target.dataset.index] = e.target.value;
      updateMemberLabels();
      scheduleSave();
    });
  });

  list.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = +btn.dataset.remove;
      members.splice(idx, 1);
      expenses.forEach(exp => {
        if (exp.payer === idx) exp.payer = 0;
        else if (exp.payer > idx) exp.payer -= 1;
        exp.split = exp.split.filter(s => s !== idx).map(s => s > idx ? s - 1 : s);
        if (exp.split.length === 0) exp.split = members.map((_, i) => i);
      });
      renderMembers();
      renderExpenses();
      scheduleSave();
    });
  });
}

function memberName(index) {
  return members[index] || `参加者${index + 1}`;
}

function updateExpensesTotal() {
  const total = expenses.reduce((sum, exp) => {
    const amt = exp.amount || 0;
    return amt > 0 ? sum + amt : sum;
  }, 0);
  $('#expenses-total').textContent = `¥${total.toLocaleString()}`;
}

function syncExpensesFromDOM() {
  $$('.expense-item').forEach((item, ei) => {
    const labelEl = item.querySelector('.exp-label');
    const amountEl = item.querySelector('.exp-amount');
    if (!expenses[ei] || !labelEl || !amountEl) return;

    expenses[ei].label = labelEl.value;
    const raw = amountEl.value;
    if (raw === '') {
      expenses[ei].amount = 0;
    } else {
      const num = parseInt(raw, 10);
      expenses[ei].amount = Number.isNaN(num) ? 0 : num;
    }
  });
}

function dismissValidationSummary() {
  const box = $('#validation-messages');
  box.classList.add('hidden');
  box.innerHTML = '';
}

function clearValidationUI() {
  dismissValidationSummary();

  $$('.expense-item').forEach((item) => {
    item.classList.remove('expense-item--invalid', 'expense-item--invalid-severe');
    item.querySelectorAll('.expense-field-msg').forEach((msg) => msg.remove());
    item.querySelectorAll('.input-invalid, .input-invalid--severe').forEach((el) => {
      el.classList.remove('input-invalid', 'input-invalid--severe');
    });
  });
}

function showFieldMessage(item, field, severe, text) {
  const existing = item.querySelector(`.expense-field-msg[data-field="${field}"]`);
  if (existing) existing.remove();

  const msg = document.createElement('p');
  msg.className = `expense-field-msg validation-icon${severe ? ' expense-field-msg--severe' : ''}`;
  msg.dataset.field = field;
  msg.append(document.createTextNode(text));

  if (field === 'label') {
    item.querySelector('.exp-label').insertAdjacentElement('afterend', msg);
  } else {
    item.querySelector('.amount-input').insertAdjacentElement('afterend', msg);
  }
}

function renderValidationSummary(warnings, errors) {
  const box = $('#validation-messages');
  const items = [];

  warnings.forEach((w) => {
    items.push(`<li class="validation-msg validation-icon">${w.text}</li>`);
  });
  errors.forEach((e) => {
    items.push(`<li class="validation-msg validation-msg--severe validation-icon">${e.text}</li>`);
  });

  box.className = 'validation-messages';
  box.innerHTML = `<ul>${items.join('')}</ul>`;
  box.classList.remove('hidden');
}

function validateExpenses() {
  syncExpensesFromDOM();
  clearValidationUI();

  const warnings = [];
  const errors = [];

  $$('.expense-item').forEach((item, ei) => {
    const labelEl = item.querySelector('.exp-label');
    const amountEl = item.querySelector('.exp-amount');
    const label = labelEl.value.trim();
    const raw = amountEl.value;
    const amount = raw === '' ? 0 : Number(raw);

    if (!label) {
      warnings.push({
        ei,
        text: `項目${ei + 1}：項目名が入力されていません。`,
      });
      labelEl.classList.add('input-invalid');
      item.classList.add('expense-item--invalid');
      showFieldMessage(item, 'label', false, '項目名を入力してください。');
    }

    if (raw !== '' && amount < 0) {
      errors.push({
        ei,
        text: `項目${ei + 1}：金額はマイナスにできません（NG）。`,
      });
      amountEl.classList.add('input-invalid', 'input-invalid--severe');
      item.classList.add('expense-item--invalid-severe');
      showFieldMessage(item, 'amount', true, '金額は0円以上で入力してください。');
    }
  });

  if (warnings.length > 0 || errors.length > 0) {
    renderValidationSummary(warnings, errors);
    const firstIssue = $('.expense-item--invalid-severe') || $('.expense-item--invalid');
    firstIssue?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }

  return true;
}

function formatBalanceLabel(balance) {
  if (balance > 0) {
    return {
      amountHtml: `+¥${balance.toLocaleString()}`,
      status: '受け取り',
      type: 'receive',
    };
  }
  if (balance < 0) {
    return {
      amountHtml: `-¥${Math.abs(balance).toLocaleString()}`,
      status: '支払い',
      type: 'pay',
    };
  }
  return {
    amountHtml: '¥0',
    status: '精算済',
    type: 'even',
  };
}

function updateBalanceChart() {
  const chart = $('#balance-chart');
  const empty = $('#balance-chart-empty');
  const tip = $('#balance-chart-tip');
  if (!chart) return;

  if ($$('.expense-item').length > 0) {
    syncExpensesFromDOM();
  }

  const hasAmount = expenses.some((exp) => (exp.amount || 0) > 0);
  if (!hasAmount) {
    chart.innerHTML = '';
    empty.classList.remove('hidden');
    tip.classList.add('hidden');
    tip.textContent = '';
    return;
  }

  const balances = calculateSettlement();
  const maxAbs = Math.max(...balances.map((b) => Math.abs(b)), 0);

  empty.classList.add('hidden');

  const rows = balances
    .map((balance, i) => ({ i, balance, name: memberName(i) }))
    .sort((a, b) => b.balance - a.balance);

  const maxReceive = Math.max(...balances, 0);
  const minPay = Math.min(...balances, 0);

  chart.innerHTML = rows.map(({ i, balance, name }) => {
    const info = formatBalanceLabel(balance);
    const barWidth = maxAbs > 0 ? (Math.abs(balance) / maxAbs) * 100 : 0;
    const isTopReceive = balance === maxReceive && maxReceive > 0;
    const isTopPay = balance === minPay && minPay < 0;

    let rowClass = 'chart-row';
    let badge = '';
    if (isTopReceive) {
      rowClass += ' chart-row--receive';
      badge = '<span class="chart-badge chart-badge--receive">受取最多</span>';
    } else if (isTopPay) {
      rowClass += ' chart-row--pay';
      badge = '<span class="chart-badge chart-badge--pay">支払最多</span>';
    }

    return `
      <div class="${rowClass}">
        <div class="chart-row-header">
          <span class="chart-name">${name}${badge}</span>
          <span class="chart-amount chart-amount--${info.type}">
            ${info.amountHtml}<span class="chart-status">${info.status}</span>
          </span>
        </div>
        <div class="chart-bar-track">
          <div class="chart-bar chart-bar--${info.type}" style="width:${barWidth}%"></div>
        </div>
      </div>
    `;
  }).join('');

  const tips = [];
  const topReceivers = rows.filter((r) => r.balance === maxReceive && maxReceive > 0);
  const topPayers = rows.filter((r) => r.balance === minPay && minPay < 0);

  if (topReceivers.length > 0) {
    const names = topReceivers.map((r) => r.name).join('・');
    tips.push(`${names}さんは受け取りが最も多いです。次の会計では支払い担当にすると公平です。`);
  }
  if (topPayers.length > 0) {
    const names = topPayers.map((r) => r.name).join('・');
    tips.push(`${names}さんは支払いが最も多いです。次の会計では支払いを控えると負担が分散されます。`);
  }

  if (tips.length > 0) {
    tip.textContent = tips.join(' ');
    tip.classList.remove('hidden');
  } else {
    tip.classList.add('hidden');
    tip.textContent = '';
  }
}

function updateMemberLabels() {
  $$('.exp-payer').forEach(select => {
    const ei = +select.dataset.ei;
    const current = select.value;
    select.innerHTML = members.map((m, i) =>
      `<option value="${i}">${memberName(i)}</option>`
    ).join('');
    select.value = String(expenses[ei]?.payer ?? current);
  });

  $$('.split-tag').forEach(tag => {
    const mi = +tag.dataset.mi;
    tag.textContent = memberName(mi);
  });

  updateBalanceChart();
}

function bindExpenseEvents(list) {
  list.querySelectorAll('.exp-label').forEach(el => {
    el.addEventListener('input', (e) => {
      expenses[+e.target.dataset.ei].label = e.target.value;
      e.target.classList.remove('input-invalid', 'input-invalid--severe');
      e.target.closest('.expense-item')?.classList.remove('expense-item--invalid', 'expense-item--invalid-severe');
      e.target.closest('.expense-item')?.querySelector('.expense-field-msg[data-field="label"]')?.remove();
      dismissValidationSummary();
      scheduleSave();
    });
  });

  list.querySelectorAll('.exp-amount').forEach(el => {
    el.addEventListener('input', (e) => {
      const raw = e.target.value;
      if (raw === '') {
        expenses[+e.target.dataset.ei].amount = 0;
      } else {
        const num = parseInt(raw, 10);
        expenses[+e.target.dataset.ei].amount = Number.isNaN(num) ? 0 : num;
      }
      e.target.classList.remove('input-invalid', 'input-invalid--severe');
      e.target.closest('.expense-item')?.classList.remove('expense-item--invalid', 'expense-item--invalid-severe');
      e.target.closest('.expense-item')?.querySelector('.expense-field-msg[data-field="amount"]')?.remove();
      dismissValidationSummary();
      updateExpensesTotal();
      updateBalanceChart();
      scheduleSave();
    });
  });

  list.querySelectorAll('.exp-payer').forEach(el => {
    el.addEventListener('change', (e) => {
      expenses[+e.target.dataset.ei].payer = +e.target.value;
      updateBalanceChart();
      scheduleSave();
    });
  });

  list.querySelectorAll('.split-tag').forEach(tag => {
    tag.addEventListener('click', () => {
      const ei = +tag.dataset.ei;
      const mi = +tag.dataset.mi;
      const exp = expenses[ei];

      if (exp.split.includes(mi)) {
        if (exp.split.length <= 1) return;
        exp.split = exp.split.filter(s => s !== mi);
        tag.classList.remove('active');
      } else {
        exp.split.push(mi);
        tag.classList.add('active');
      }
      updateBalanceChart();
      scheduleSave();
    });
  });

  list.querySelectorAll('[data-remove-exp]').forEach(btn => {
    btn.addEventListener('click', () => {
      expenses.splice(+btn.dataset.removeExp, 1);
      renderExpenses();
      scheduleSave();
    });
  });
}

function renderExpenses() {
  const list = $('#expenses-list');
  list.innerHTML = '';

  expenses.forEach((exp, ei) => {
    const item = document.createElement('div');
    item.className = 'expense-item';

    const payerOptions = members.map((m, i) =>
      `<option value="${i}" ${exp.payer === i ? 'selected' : ''}>${memberName(i)}</option>`
    ).join('');

    const splitTags = members.map((m, i) =>
      `<button type="button" class="split-tag ${exp.split.includes(i) ? 'active' : ''}" data-ei="${ei}" data-mi="${i}">${memberName(i)}</button>`
    ).join('');

    const amountValue = exp.amount === 0 ? '' : exp.amount;

    item.innerHTML = `
      <div class="expense-header">
        <span>項目 ${ei + 1}</span>
        ${expenses.length > 1 ? `<button type="button" class="btn-icon btn-remove" data-remove-exp="${ei}">✕</button>` : ''}
      </div>
      <div class="expense-fields">
        <input type="text" placeholder="項目名" value="${exp.label}" data-ei="${ei}" class="exp-label">
        <div class="amount-input">
          <span>¥</span>
          <input type="number" placeholder="金額" value="${amountValue}" data-ei="${ei}" class="exp-amount">
        </div>
        <div>
          <label class="field-label-small">支払った人</label>
          <select data-ei="${ei}" class="exp-payer">${payerOptions}</select>
        </div>
        <div>
          <label class="field-label-small field-label-small--spaced">割り勘する人</label>
          <div class="split-checkboxes">${splitTags}</div>
        </div>
      </div>
    `;
    list.appendChild(item);
  });

  updateExpensesTotal();
  bindExpenseEvents(list);
  updateBalanceChart();
}

$('#btn-add-member').addEventListener('click', () => {
  members.push(`参加者${members.length + 1}`);
  expenses.forEach(exp => exp.split.push(members.length - 1));
  renderMembers();
  renderExpenses();
  scheduleSave();
});

$('#btn-add-expense').addEventListener('click', () => {
  expenses.push({
    label: '',
    amount: 0,
    payer: 0,
    split: members.map((_, i) => i),
  });
  renderExpenses();
  scheduleSave();
});

$('#event-name').addEventListener('input', scheduleSave);
$('#event-date').addEventListener('change', scheduleSave);

$('#btn-new-event').addEventListener('click', createAndSetNewEvent);
$('#btn-create-event').addEventListener('click', createAndSetNewEvent);

$('#btn-back-to-list').addEventListener('click', () => {
  $$('.tab').forEach((t) => t.classList.remove('active'));
  $$('.panel').forEach((p) => p.classList.remove('active'));
  $('.tab[data-tab="events"]').classList.add('active');
  $('#panel-events').classList.add('active');
  renderEventList();
});

$('#btn-edit-event').addEventListener('click', () => {
  const event = getCurrentEvent();
  if (!event) return;
  loadEventIntoUI(event, false);
  switchToDetailTab();
});

function calculateSettlement() {
  const balances = members.map(() => 0);

  expenses.forEach(exp => {
    const amount = exp.amount || 0;
    const splitCount = exp.split.length || 1;
    const share = Math.floor(amount / splitCount);
    const rem = amount % splitCount;

    exp.split.forEach((mi, idx) => {
      balances[mi] -= share + (idx < rem ? 1 : 0);
    });
    balances[exp.payer] += amount;
  });

  return balances;
}

function computeTransfers(balances) {
  const debtors = [];
  const creditors = [];

  balances.forEach((bal, i) => {
    if (bal < 0) debtors.push({ index: i, amount: -bal });
    else if (bal > 0) creditors.push({ index: i, amount: bal });
  });

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const transfers = [];
  let di = 0;
  let ci = 0;

  while (di < debtors.length && ci < creditors.length) {
    const pay = Math.min(debtors[di].amount, creditors[ci].amount);
    if (pay > 0) {
      transfers.push({
        from: debtors[di].index,
        to: creditors[ci].index,
        amount: pay,
      });
    }
    debtors[di].amount -= pay;
    creditors[ci].amount -= pay;
    if (debtors[di].amount === 0) di++;
    if (creditors[ci].amount === 0) ci++;
  }

  return transfers;
}

$('#btn-calculate').addEventListener('click', () => {
  if (!validateExpenses()) {
    $('#result-area').classList.add('hidden');
    return;
  }

  const balances = calculateSettlement();
  const transfers = computeTransfers(balances);

  renderSettlementResult({ balances, transfers }, members);

  const idx = events.findIndex((e) => e.id === currentEventId);
  if (idx !== -1) {
    events[idx].settlement = {
      balances: [...balances],
      transfers: transfers.map((t) => ({
        from: t.from,
        to: t.to,
        amount: t.amount,
      })),
    };
    saveCurrentEvent();
  }

  updateBalanceChart();

  const resultArea = $('#result-area');
  resultArea.classList.remove('hidden');
  resultArea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

loadFromStorage();
renderEventList();
