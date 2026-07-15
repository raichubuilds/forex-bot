import { useState, useEffect, useCallback } from 'react';
import { directus } from '../lib/directus';
import { readItems } from '@directus/sdk';
import DataTable from '../components/DataTable';
import { Search, Zap, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 20;

function fmtDate(val) {
  if (!val) return '—';
  return new Date(val).toLocaleString('tr-TR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

function fmtPrice(v) {
  if (v == null) return '—';
  return parseFloat(v).toFixed(5);
}

const DIR_COLORS = { LONG: 'badge-green', SHORT: 'badge-red' };
const STATUS_COLORS = {
  OPEN: 'badge-yellow',
  CLOSED_PROFIT: 'badge-green',
  CLOSED_LOSS: 'badge-red',
};
const STATUS_LABELS = {
  OPEN: '🟡 Açık',
  CLOSED_PROFIT: '✅ Kâr',
  CLOSED_LOSS: '❌ Zarar',
};

const columns = [
  {
    key: 'date_created', label: 'Açılış Zamanı', width: '155px',
    render: v => <span className="mono">{fmtDate(v)}</span>
  },
  {
    key: 'symbol', label: 'Sembol', width: '110px',
    render: v => <span className="badge badge-blue">{v?.replace('OANDA:', '') || '—'}</span>
  },
  {
    key: 'direction', label: 'Yön', width: '80px',
    render: v => <span className={`badge ${DIR_COLORS[v] || 'badge-gray'}`}>{v === 'LONG' ? '▲ LONG' : '▼ SHORT'}</span>
  },
  {
    key: 'status', label: 'Durum', width: '110px',
    render: v => <span className={`badge ${STATUS_COLORS[v] || 'badge-gray'}`}>{STATUS_LABELS[v] || v}</span>
  },
  {
    key: 'entry_price', label: 'Giriş', width: '90px',
    render: v => <span className="mono">{fmtPrice(v)}</span>
  },
  {
    key: 'current_price', label: 'Anlık', width: '90px',
    render: v => <span className="mono">{fmtPrice(v)}</span>
  },
  {
    key: 'stop_loss', label: 'Stop Loss', width: '90px',
    render: v => <span className="mono text-red">{fmtPrice(v)}</span>
  },
  {
    key: 'take_profit', label: 'Take Profit', width: '90px',
    render: v => <span className="mono text-green">{fmtPrice(v)}</span>
  },
  {
    key: 'pnl_percentage', label: 'PnL %', width: '90px',
    render: v => {
      if (v == null) return <span className="text-muted">—</span>;
      const n = parseFloat(v);
      const cls = n > 0 ? 'pnl-positive' : n < 0 ? 'pnl-negative' : 'text-muted';
      return <span className={`mono ${cls}`}>{n > 0 ? '+' : ''}{n.toFixed(3)}%</span>;
    }
  },
  {
    key: 'close_price', label: 'Kapanış', width: '90px',
    render: v => v ? <span className="mono">{fmtPrice(v)}</span> : <span className="text-muted">—</span>
  },
  {
    key: 'master_ai_reason', label: 'Master AI Kararı',
    render: v => v ? (
      <span className="text-truncate ai-reason" title={v}>
        {v.length > 120 ? v.slice(0, 120) + '...' : v}
      </span>
    ) : <span className="text-muted">—</span>
  },
];

export default function TradesPage() {
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(false);

  // Özet istatistikler
  const [stats, setStats] = useState({ open: 0, profit: 0, loss: 0, avgPnl: 0 });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const filter = {};
      if (search) filter.symbol = { _icontains: search };
      if (statusFilter) filter.status = { _eq: statusFilter };

      const [items, meta, allItems] = await Promise.all([
        directus.request(readItems('trades', {
          filter,
          sort: ['-date_created'],
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        })),
        directus.request(readItems('trades', {
          filter,
          aggregate: { count: ['id'] },
        })),
        directus.request(readItems('trades', {
          aggregate: { count: ['id'] },
          groupBy: ['status'],
        })),
      ]);

      setData(items);
      setTotal(Number(meta[0]?.count?.id || 0));

      // İstatistikleri hesapla
      const statMap = {};
      allItems.forEach(r => { statMap[r.status] = Number(r.count?.id || 0); });
      setStats({
        open: statMap['OPEN'] || 0,
        profit: statMap['CLOSED_PROFIT'] || 0,
        loss: statMap['CLOSED_LOSS'] || 0,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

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
          <Zap size={22} />
          <div>
            <h2>Karar & İşlem Logları</h2>
            <p className="page-sub">Master AI'ın açtığı tüm sanal işlemler ve gerçek zamanlı PnL takibi</p>
          </div>
        </div>
        <div className="page-actions">
          <form onSubmit={handleSearch} className="search-form">
            <div className="search-input-wrap">
              <Search size={15} className="search-icon" />
              <input
                className="search-input"
                placeholder="Sembol ara..."
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-secondary">Ara</button>
          </form>
          <select
            className="filter-select"
            value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
          >
            <option value="">Tüm Durumlar</option>
            <option value="OPEN">Açık</option>
            <option value="CLOSED_PROFIT">Kâr ile Kapandı</option>
            <option value="CLOSED_LOSS">Zarar ile Kapandı</option>
          </select>
          <button className="btn-icon" onClick={fetchData} title="Yenile">
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* İstatistik Kartları */}
      <div className="stats-row">
        <div className="stat-chip stat-chip--yellow">
          <span className="stat-num">{stats.open}</span>
          <span className="stat-label">Açık İşlem</span>
        </div>
        <div className="stat-chip stat-chip--green">
          <span className="stat-num">{stats.profit}</span>
          <span className="stat-label">Kâr ile Kapandı</span>
        </div>
        <div className="stat-chip stat-chip--red">
          <span className="stat-num">{stats.loss}</span>
          <span className="stat-label">Zarar ile Kapandı</span>
        </div>
        <div className="stat-chip">
          <span className="stat-num">{total.toLocaleString('tr-TR')}</span>
          <span className="stat-label">Toplam İşlem</span>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={data}
        loading={loading}
        page={page}
        totalPages={Math.ceil(total / PAGE_SIZE)}
        onPageChange={setPage}
        emptyMessage="Henüz işlem açılmadı. Master AI piyasayı analiz ediyor..."
      />
    </div>
  );
}
