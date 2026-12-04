// 長期投資複利回測實驗室 - 核心引擎與互動控制
// 純前端記憶體內運算，不留存任何使用者資料

let marketData = null;
let chartInstance = null;

const state = {
    strategy: 'dca', // 'dca' | 'lump'
    indexKey: 'SP500',
    amount: 10000,
    startDate: '2015-01-01',
    endDate: '',
    dcaDay: 5,
    activePreset: '2015_full'
};

const QUICK_AMOUNTS = {
    dca: [
        { label: '5千', value: 5000 },
        { label: '1萬', value: 10000 },
        { label: '3萬', value: 30000 },
        { label: '5萬', value: 50000 }
    ],
    lump: [
        { label: '10萬', value: 100000 },
        { label: '50萬', value: 500000 },
        { label: '100萬', value: 1000000 },
        { label: '300萬', value: 3000000 }
    ]
};

// 初始化
document.addEventListener('DOMContentLoaded', async () => {
    initChart();
    bindEvents();
    checkLocalServerMode();
    await loadMarketData();
});

function checkLocalServerMode() {
    const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const refreshBtn = document.getElementById('refreshBtn');
    if (isLocal && refreshBtn) {
        refreshBtn.style.display = 'inline-flex';
    }
}

async function loadMarketData() {
    try {
        if (window.location.protocol !== 'file:') {
            try {
                const res = await fetch(`./data/market_data.json?t=${Date.now()}`);
                if (res.ok) {
                    marketData = await res.json();
                }
            } catch (_) {
                // Fallback to embedded JS data below
            }
        }
        if (!marketData && window.__MARKET_DATA__) {
            marketData = window.__MARKET_DATA__;
        }
        if (!marketData) throw new Error('無法讀取市場數據');

        // 更新頂部狀態與各標的最新點位
        const spLatest = marketData.indices.SP500.latest_date;
        const twLatest = marketData.indices.TWII.latest_date;
        const maxDate = spLatest > twLatest ? spLatest : twLatest;

        document.getElementById('dataUpdatedText').textContent = `數據已更新至 ${maxDate}`;

        for (const [key, idxObj] of Object.entries(marketData.indices)) {
            const el = document.getElementById(`price-${key}`);
            if (el) {
                el.textContent = formatNumber(idxObj.latest_price, 2);
            }
        }

        // 設定日期輸入框上限與預設結束日
        const startInput = document.getElementById('startDate');
        const endInput = document.getElementById('endDate');
        startInput.max = maxDate;
        endInput.max = maxDate;
        if (!state.endDate) {
            state.endDate = maxDate;
            endInput.value = maxDate;
        }

        renderQuickAmounts();
        runBacktestAndRender();
    } catch (err) {
        document.getElementById('dataUpdatedText').textContent = '資料載入失敗，請確認 data/market_data.json';
        console.error(err);
    }
}

function bindEvents() {
    // 策略切換
    document.querySelectorAll('#strategyControl .seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#strategyControl .seg-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.strategy = btn.dataset.strategy;

            const amountInput = document.getElementById('amountInput');
            const amountSlider = document.getElementById('amountSlider');
            const amountLabel = document.getElementById('amountLabel');
            const dcaDayRow = document.getElementById('dcaDayRow');

            if (state.strategy === 'dca') {
                amountLabel.textContent = '3. 每月定期定額投入金額';
                amountSlider.min = 1000;
                amountSlider.max = 100000;
                amountSlider.step = 1000;
                state.amount = 10000;
                dcaDayRow.style.display = 'block';
            } else {
                amountLabel.textContent = '3. 單筆初始投入金額';
                amountSlider.min = 50000;
                amountSlider.max = 5000000;
                amountSlider.step = 50000;
                state.amount = 1000000;
                dcaDayRow.style.display = 'none';
            }

            amountInput.value = state.amount;
            amountSlider.value = state.amount;
            renderQuickAmounts();
            runBacktestAndRender();
        });
    });

    // 標的切換
    document.querySelectorAll('#indexCards .index-card').forEach(card => {
        card.addEventListener('click', () => {
            document.querySelectorAll('#indexCards .index-card').forEach(c => c.classList.remove('active'));
            card.classList.add('active');
            state.indexKey = card.dataset.index;
            runBacktestAndRender();
        });
    });

    // 金額輸入與滑桿連動
    const amountInput = document.getElementById('amountInput');
    const amountSlider = document.getElementById('amountSlider');

    amountInput.addEventListener('input', () => {
        const val = Math.max(100, Number(amountInput.value) || 0);
        state.amount = val;
        if (val <= Number(amountSlider.max)) {
            amountSlider.value = val;
        }
        runBacktestAndRender();
    });

    amountSlider.addEventListener('input', () => {
        state.amount = Number(amountSlider.value);
        amountInput.value = state.amount;
        runBacktestAndRender();
    });

    // 日期變更
    const startInput = document.getElementById('startDate');
    const endInput = document.getElementById('endDate');

    startInput.addEventListener('change', () => {
        clearPresetActive();
        state.startDate = startInput.value;
        runBacktestAndRender();
    });

    endInput.addEventListener('change', () => {
        clearPresetActive();
        state.endDate = endInput.value;
        runBacktestAndRender();
    });

    // 每月扣款日
    const dcaDayInput = document.getElementById('dcaDay');
    dcaDayInput.addEventListener('input', () => {
        state.dcaDay = Number(dcaDayInput.value);
        document.getElementById('dcaDayVal').textContent = `每月 ${state.dcaDay} 號`;
        runBacktestAndRender();
    });

    // 快速情境按鈕
    document.querySelectorAll('.preset-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            if (!marketData) return;
            document.querySelectorAll('.preset-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            applyPreset(chip.dataset.preset);
        });
    });

    // 逐年表折疊
    document.getElementById('toggleTableBtn').addEventListener('click', () => {
        const wrapper = document.getElementById('yearlyTableWrapper');
        const icon = document.getElementById('tableToggleIcon');
        wrapper.classList.toggle('collapsed');
        icon.textContent = wrapper.classList.contains('collapsed') ? '展開 ▼' : '收合 ▲';
    });

    // 本地同步最新按鈕
    document.getElementById('refreshBtn').addEventListener('click', async () => {
        const btn = document.getElementById('refreshBtn');
        btn.textContent = '同步中...';
        btn.disabled = true;
        try {
            const res = await fetch('/api/refresh', { method: 'POST' });
            if (res.ok) {
                await loadMarketData();
            }
        } finally {
            btn.textContent = '↻ 同步最新';
            btn.disabled = false;
        }
    });

    window.addEventListener('resize', () => {
        if (chartInstance) chartInstance.resize();
    });
}

function clearPresetActive() {
    document.querySelectorAll('.preset-chip').forEach(c => c.classList.remove('active'));
}

function applyPreset(presetKey) {
    const idxObj = marketData.indices[state.indexKey];
    const maxDate = idxObj.latest_date;
    const endDt = new Date(maxDate);

    let startStr = '2015-01-01';
    if (presetKey === '2010_full') {
        startStr = '2010-01-01';
    } else if (presetKey === '2020_covid') {
        startStr = '2020-03-23';
    } else if (presetKey === '2022_bear') {
        startStr = '2022-01-03';
    } else if (presetKey === 'last_5y') {
        const d = new Date(endDt);
        d.setFullYear(d.getFullYear() - 5);
        startStr = d.toISOString().slice(0, 10);
    } else if (presetKey === 'last_3y') {
        const d = new Date(endDt);
        d.setFullYear(d.getFullYear() - 3);
        startStr = d.toISOString().slice(0, 10);
    }

    state.startDate = startStr;
    state.endDate = maxDate;
    document.getElementById('startDate').value = startStr;
    document.getElementById('endDate').value = maxDate;
    runBacktestAndRender();
}

function renderQuickAmounts() {
    const container = document.getElementById('quickAmounts');
    const items = QUICK_AMOUNTS[state.strategy];
    container.innerHTML = items.map(item =>
        `<button class="quick-amt-btn" data-val="${item.value}">${item.label}</button>`
    ).join('');

    container.querySelectorAll('.quick-amt-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const val = Number(btn.dataset.val);
            state.amount = val;
            document.getElementById('amountInput').value = val;
            document.getElementById('amountSlider').value = Math.min(val, Number(document.getElementById('amountSlider').max));
            runBacktestAndRender();
        });
    });
}

// 核心回測演算法
function runBacktestAndRender() {
    if (!marketData) return;

    const idxObj = marketData.indices[state.indexKey];
    const rawSeries = idxObj.data;

    // 過濾起訖區間
    const series = rawSeries.filter(([dt]) => dt >= state.startDate && dt <= state.endDate);
    if (series.length < 2) {
        return;
    }

    let units = 0;
    let totalInvested = 0;
    let buyCount = 0;
    let peakValue = 0;
    let maxDrawdown = 0;

    const cashflows = []; // 用於計算精確年化報酬率 (XIRR)
    const dates = [];
    const investedArr = [];
    const valueArr = [];
    const priceArr = [];
    const yearlyMap = new Map();

    if (state.strategy === 'lump') {
        const [firstDate, firstPrice] = series[0];
        units = state.amount / firstPrice;
        totalInvested = state.amount;
        buyCount = 1;
        cashflows.push({ date: firstDate, amount: -state.amount });

        for (const [dt, price] of series) {
            const val = units * price;
            if (val > peakValue) peakValue = val;
            const dd = peakValue > 0 ? (val - peakValue) / peakValue : 0;
            if (dd < maxDrawdown) maxDrawdown = dd;

            dates.push(dt);
            investedArr.push(Math.round(totalInvested));
            valueArr.push(Math.round(val));
            priceArr.push(price);

            const yr = dt.slice(0, 4);
            yearlyMap.set(yr, { year: yr, date: dt, price, invested: totalInvested, value: val });
        }
    } else {
        // 定期定額 (DCA): 每月在指定扣款日或之後第一個交易日買進
        let lastBoughtMonth = '';

        // 預先找出每月應扣款日
        const monthFirstIdx = new Map();
        series.forEach(([dt], i) => {
            const ym = dt.slice(0, 7);
            if (!monthFirstIdx.has(ym)) monthFirstIdx.set(ym, []);
            monthFirstIdx.get(ym).push(i);
        });

        const buyIndices = new Set();
        const startYm = series[0][0].slice(0, 7);

        for (const [ym, indices] of monthFirstIdx.entries()) {
            let chosen = indices.find(i => Number(series[i][0].slice(8, 10)) >= state.dcaDay);
            if (chosen === undefined) {
                // 若該月扣款日在最後幾天且全遇假日，或是起始月份起始日已過扣款日
                chosen = (ym === startYm) ? indices[0] : indices[indices.length - 1];
            }
            buyIndices.add(chosen);
        }

        series.forEach(([dt, price], i) => {
            if (buyIndices.has(i)) {
                units += state.amount / price;
                totalInvested += state.amount;
                buyCount += 1;
                cashflows.push({ date: dt, amount: -state.amount });
            }
            const val = units * price;
            if (val > peakValue) peakValue = val;
            const dd = peakValue > 0 ? (val - peakValue) / peakValue : 0;
            if (dd < maxDrawdown) maxDrawdown = dd;

            dates.push(dt);
            investedArr.push(Math.round(totalInvested));
            valueArr.push(Math.round(val));
            priceArr.push(price);

            const yr = dt.slice(0, 4);
            yearlyMap.set(yr, { year: yr, date: dt, price, invested: totalInvested, value: val });
        });
    }

    const finalDate = dates[dates.length - 1];
    const finalValue = valueArr[valueArr.length - 1];
    const netReturn = finalValue - totalInvested;
    const returnPct = totalInvested > 0 ? (netReturn / totalInvested) * 100 : 0;
    const multiple = totalInvested > 0 ? finalValue / totalInvested : 0;

    // 計算 XIRR (年化報酬率)
    cashflows.push({ date: finalDate, amount: finalValue });
    const cagr = computeXIRR(cashflows) * 100;

    // 更新 KPI 卡片
    document.getElementById('kpiInvested').textContent = `$${formatNumber(totalInvested, 0)}`;
    document.getElementById('kpiInvestCount').textContent =
        state.strategy === 'dca' ? `共扣款 ${buyCount} 個月` : `單筆買進於 ${series[0][0]}`;

    document.getElementById('kpiFinalValue').textContent = `$${formatNumber(finalValue, 0)}`;
    document.getElementById('kpiMultiple').textContent = `資產放大 ${multiple.toFixed(2)} 倍`;

    const retEl = document.getElementById('kpiTotalReturn');
    retEl.textContent = `${netReturn >= 0 ? '+' : ''}$${formatNumber(netReturn, 0)}`;
    retEl.className = `kpi-value ${netReturn >= 0 ? 'emerald' : 'red-text'}`;

    const pctEl = document.getElementById('kpiReturnPct');
    pctEl.textContent = `累計報酬率 ${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(1)}%`;
    pctEl.className = `kpi-sub ${netReturn >= 0 ? 'emerald' : 'red-text'}`;

    document.getElementById('kpiCagr').textContent = `${isFinite(cagr) ? (cagr >= 0 ? '+' : '') + cagr.toFixed(2) + '%' : '--'}`;
    document.getElementById('kpiMdd').textContent = `期間最大回撤: ${(maxDrawdown * 100).toFixed(1)}%`;

    // 更新圖表標題
    const stratName = state.strategy === 'dca' ? '定期定額' : '單筆投入';
    document.getElementById('chartTitle').textContent = `${idxObj.name} — ${stratName}複利成長曲線`;
    document.getElementById('chartSubtitle').textContent = `回測區間：${dates[0]} 至 ${finalDate}（共 ${dates.length} 個交易日）`;

    renderChart(dates, valueArr, investedArr, priceArr);
    renderYearlyTable(Array.from(yearlyMap.values()));
}

// 使用二分法求解 XIRR (Money-Weighted Annualized Return)
function computeXIRR(cashflows) {
    if (cashflows.length < 2) return 0;
    const t0 = new Date(cashflows[0].date).getTime();
    const totalDays = (new Date(cashflows[cashflows.length - 1].date).getTime() - t0) / 86400000;
    if (totalDays < 30) return 0;

    const npv = (rate) => {
        let sum = 0;
        for (const cf of cashflows) {
            const years = (new Date(cf.date).getTime() - t0) / (365.0 * 86400000);
            sum += cf.amount / Math.pow(1 + rate, years);
        }
        return sum;
    };

    let low = -0.95;
    let high = 5.0;
    if (npv(low) * npv(high) > 0) return NaN;

    for (let i = 0; i < 60; i++) {
        const mid = (low + high) / 2;
        if (npv(mid) > 0) {
            low = mid;
        } else {
            high = mid;
        }
    }
    return (low + high) / 2;
}

function initChart() {
    const dom = document.getElementById('growthChart');
    chartInstance = echarts.init(dom);
}

function renderChart(dates, valueArr, investedArr, priceArr) {
    const option = {
        backgroundColor: 'transparent',
        tooltip: {
            trigger: 'axis',
            backgroundColor: 'rgba(255, 255, 255, 0.98)',
            borderColor: '#e2e8f0',
            borderWidth: 1,
            textStyle: { color: '#0f172a', fontSize: 13 },
            extraCssText: 'box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.12); border-radius: 10px;',
            formatter: (params) => {
                const idx = params[0].dataIndex;
                const dt = dates[idx];
                const val = valueArr[idx];
                const inv = investedArr[idx];
                const px = priceArr[idx];
                const diff = val - inv;
                const pct = inv > 0 ? (diff / inv) * 100 : 0;
                const color = diff >= 0 ? '#059669' : '#dc2626';

                return `
                    <div style="font-weight:700; margin-bottom:6px; border-bottom:1px solid #e2e8f0; padding-bottom:4px;">
                        ${dt} <span style="color:#64748b; font-weight:400;">(指數 ${formatNumber(px, 2)})</span>
                    </div>
                    <div style="display:flex; justify-content:space-between; gap:18px; margin-bottom:3px;">
                        <span style="color:#059669; font-weight:600;">● 複利總金額</span>
                        <strong>$${formatNumber(val, 0)}</strong>
                    </div>
                    <div style="display:flex; justify-content:space-between; gap:18px; margin-bottom:3px;">
                        <span style="color:#d97706; font-weight:600;">● 累計投入本金</span>
                        <strong>$${formatNumber(inv, 0)}</strong>
                    </div>
                    <div style="display:flex; justify-content:space-between; gap:18px; margin-top:6px; padding-top:4px; border-top:1px dashed #e2e8f0;">
                        <span>當下淨損益</span>
                        <strong style="color:${color};">${diff >= 0 ? '+' : ''}$${formatNumber(diff, 0)} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)</strong>
                    </div>
                `;
            }
        },
        grid: {
            left: '2%',
            right: '4%',
            top: '6%',
            bottom: '16%',
            containLabel: true
        },
        xAxis: {
            type: 'category',
            data: dates,
            boundaryGap: false,
            axisLine: { lineStyle: { color: '#cbd5e1' } },
            axisLabel: { color: '#64748b', fontSize: 11 }
        },
        yAxis: {
            type: 'value',
            splitLine: { lineStyle: { color: '#f1f5f9' } },
            axisLabel: {
                color: '#64748b',
                fontSize: 11,
                formatter: (v) => v >= 10000 ? `${(v / 10000).toFixed(0)}萬` : v
            }
        },
        dataZoom: [
            { type: 'inside', start: 0, end: 100 },
            {
                type: 'slider',
                height: 20,
                bottom: 6,
                borderColor: '#e2e8f0',
                backgroundColor: '#f8fafc',
                fillerColor: 'rgba(16, 185, 129, 0.15)',
                handleStyle: { color: '#10b981' },
                textStyle: { color: '#64748b' }
            }
        ],
        series: [
            {
                name: '複利成長總金額',
                type: 'line',
                data: valueArr,
                showSymbol: false,
                smooth: false,
                lineStyle: { width: 2.5, color: '#059669' },
                areaStyle: {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        { offset: 0, color: 'rgba(16, 185, 129, 0.25)' },
                        { offset: 1, color: 'rgba(16, 185, 129, 0.02)' }
                    ])
                }
            },
            {
                name: '累計投入本金',
                type: 'line',
                data: investedArr,
                showSymbol: false,
                step: state.strategy === 'dca' ? 'end' : false,
                lineStyle: { width: 2, type: 'dashed', color: '#d97706' }
            }
        ]
    };

    chartInstance.setOption(option, true);
}

function renderYearlyTable(rows) {
    const tbody = document.getElementById('yearlyTableBody');
    tbody.innerHTML = rows.map(r => {
        const profit = r.value - r.invested;
        const pct = r.invested > 0 ? (profit / r.invested) * 100 : 0;
        const colorCls = profit >= 0 ? 'emerald' : 'red-text';

        return `
            <tr>
                <td><strong>${r.year}</strong> <span style="color:#64748b;font-size:0.75rem;">(${r.date.slice(5)})</span></td>
                <td>${formatNumber(r.price, 2)}</td>
                <td class="amber">$${formatNumber(r.invested, 0)}</td>
                <td><strong>$${formatNumber(r.value, 0)}</strong></td>
                <td class="${colorCls}">${profit >= 0 ? '+' : ''}$${formatNumber(profit, 0)}</td>
                <td class="${colorCls}"><strong>${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%</strong></td>
            </tr>
        `;
    }).join('');
}

function formatNumber(num, decimals = 0) {
    return Number(num).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}
