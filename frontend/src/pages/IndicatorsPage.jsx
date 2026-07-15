import { useState, useEffect, useCallback } from 'react';
import { directus } from '../lib/directus';
import { readItems } from '@directus/sdk';
import DataTable from '../components/DataTable';
import { Search, BarChart2, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 20;

function fmtDate(val) {
  if (!val) return '—';
  return new Date(val).toLocaleString('tr-TR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

function fmtNum(v, decimals = 2) {
  if (v == null) return '—';
  return parseFloat(v).toFixed(decimals);
}

const SIGNAL_COLORS = {
  STRONG_BUY: 'badge-green',
  BUY: 'badge-teal',
  NEUTRAL: 'badge-gray',
  SELL: 'badge-orange',
  STRONG_SELL: 'badge-red',
};

const TREND_COLORS = {
  UPTREND: 'text-green',
  DOWNTREND: 'text-red',
};

const SENTIMENT_COLORS = {
  Bullish: 'badge-green',
  Bearish: 'badge-red',
  Neutral: 'badge-gray',
};

const columns = [
  {
    key: 'date_created', label: 'Tarih / Saat', width: '155px',
    render: v => <span className="mono">{fmtDate(v)}</span>
  },
  {
    key: 'symbol', label: 'Sembol', width: '110px',
    render: v => <span className="badge badge-blue">{v?.replace('OANDA:', '') || '—'}</span>
  },
  {
    key: 'algo_signal', label: 'Algo V3 Sinyali', width: '130px',
    render: (v, row) => (
      <div className="signal-cell">
        <span className={`badge ${SIGNAL_COLORS[v] || 'badge-gray'}`}>{v || '—'}</span>
        {row.algo_strength != null && (
          <span className="strength-bar">
            <span className="strength-fill" style={{ width: `${row.algo_strength * 10}%` }} />
          </span>
        )}
        <span className="mono text-muted">{row.algo_strength}/10</span>
      </div>
    )
  },
  {
    key: 'ema_trend', label: 'Trend', width: '90px',
    render: v => <span className={`mono ${TREND_COLORS[v] || ''}`}>{v || '—'}</span>
  },
  {
    key: 'rsi_value', label: 'RSI', width: '70px',
    render: v => {
      const n = parseFloat(v);
      const cls = n > 70 ? 'text-red' : n < 30 ? 'text-green' : 'text-muted';
      return <span className={`mono ${cls}`}>{fmtNum(v)}</span>;
    }
  },
  {
    key: 'macd_signal', label: 'MACD', width: '80px',
    render: v => <span className={`mono ${v === 'Bullish' ? 'text-green' : v === 'Bearish' ? 'text-red' : 'text-muted'}`}>{v || '—'}</span>
  },
  {
    key: 'bollinger_position', label: 'Bollinger', width: '115px',
    render: v => <span className="mono text-muted" style={{ fontSize: '11px' }}>{v || '—'}</span>
  },
  {
    key: 'volume_spike', label: 'Hacim', width: '70px',
    render: v => <span className={`badge ${v ? 'badge-yellow' : 'badge-gray'}`}>{v ? '🔥 Spike' : 'Normal'}</span>
  },
  {
    key: 'order_block_type', label: 'Order Block', width: '120px',
    render: (v, row) => v ? (
      <div>
        <span className={`badge ${v.includes('BULL') ? 'badge-green' : 'badge-red'}`} style={{ fontSize: '10px' }}>{v}</span>
        <span className="mono text-muted" style={{ display: 'block', fontSize: '10px' }}>@ {fmtNum(row.order_block_price, 5)}</span>
      </div>
    ) : <span className="text-muted">—</span>
  },
  {
    key: 'ai_sentiment', label: 'AI Yorum', width: '90px',
    render: v => v ? <span className={`badge ${SENTIMENT_COLORS[v] || 'badge-gray'}`}>{v}</span> : <span className="text-muted">—</span>
  },
  {
    key: 'ai_reason', label: 'AI Açıklaması',
    render: v => v ? <span className="text-truncate" title={v}>{v}</span> : <span className="text-muted">—</span>
  },
];

export default function IndicatorsPage() {
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const filter = search ? { symbol: { _icontains: search } } : {};
      const [items, meta] = await Promise.all([
        directus.request(readItems('indicator_logs', {
          filter,
          sort: ['-date_created'],
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        })),
        directus.request(readItems('indicator_logs', {
          filter,
          aggregate: { count: ['id'] },
        })),
      ]);
      setData(items);
      setTotal(Number(meta[0]?.count?.id || 0));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput);
  };

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title">
          <BarChart2 size={22} />
          <div>
            <h2>İndikatör Logları</h2>
            <p className="page-sub">Algo V3 Smart Money + Price Action analiz kayıtları (her 1 dk)</p>
          </div>
        </div>
        <div className="page-actions">
          <form onSubmit={handleSearch} className="search-form">
            <div className="search-input-wrap">
              <Search size={15} className="search-icon" />
              <input
                className="search-input"
                placeholder="Sembol ara... (örn: EUR_USD)"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-secondary">Ara</button>
          </form>
          <button className="btn-icon" onClick={fetchData} title="Yenile">
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      <div className="stats-row">
        <div className="stat-chip">
          <span className="stat-num">{total.toLocaleString('tr-TR')}</span>
          <span className="stat-label">Toplam Kayıt</span>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={data}
        loading={loading}
        page={page}
        totalPages={Math.ceil(total / PAGE_SIZE)}
        onPageChange={setPage}
        emptyMessage="Henüz indikatör kaydı yok. Sistem çalışmaya başladığında burası dolacak."
      />
    </div>
  );
}
