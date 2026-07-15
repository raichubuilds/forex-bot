import { useState, useEffect, useCallback } from 'react';
import { directus } from '../lib/directus';
import { readItems } from '@directus/sdk';
import DataTable from '../components/DataTable';
import { Search, Newspaper, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 20;

const SENTIMENT_COLORS = {
  Bullish: 'badge-green',
  Bearish: 'badge-red',
  Neutral: 'badge-gray',
};

const IMPORTANCE_LABELS = { 0: '—', 1: 'Düşük', 2: 'Orta', 3: 'Yüksek' };
const IMPORTANCE_COLORS = { 0: 'badge-gray', 1: 'badge-blue', 2: 'badge-yellow', 3: 'badge-red' };

function fmtDate(val) {
  if (!val) return '—';
  return new Date(val).toLocaleString('tr-TR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

const columns = [
  {
    key: 'news_datetime', label: 'Tarih / Saat', width: '160px',
    render: v => <span className="mono">{fmtDate(v)}</span>
  },
  {
    key: 'source', label: 'Kaynak', width: '120px',
    render: v => <span className="badge badge-blue">{v || '—'}</span>
  },
  { key: 'headline', label: 'Başlık' },
  {
    key: 'importance', label: 'Önem', width: '80px',
    render: v => <span className={`badge ${IMPORTANCE_COLORS[v] || 'badge-gray'}`}>{IMPORTANCE_LABELS[v] || '—'}</span>
  },
  {
    key: 'impact_score', label: 'Etki Skoru', width: '90px',
    render: v => {
      if (v == null || v === 0) return <span className="mono text-muted">—</span>;
      const cls = v > 0 ? 'text-green' : 'text-red';
      return <span className={`mono ${cls}`}>{v > 0 ? `+${v}` : v}</span>;
    }
  },
  {
    key: 'sentiment', label: 'Yön', width: '90px',
    render: v => v ? <span className={`badge ${SENTIMENT_COLORS[v] || 'badge-gray'}`}>{v}</span> : <span className="text-muted">—</span>
  },
  {
    key: 'affected_assets', label: 'Etkilenen', width: '140px',
    render: v => {
      if (!v || !Array.isArray(v) || v.length === 0) return <span className="text-muted">—</span>;
      return <div className="tag-list">{v.map(a => <span key={a} className="tag">{a}</span>)}</div>;
    }
  },
  {
    key: 'is_evaluated', label: 'AI', width: '60px',
    render: v => <span className={`badge ${v ? 'badge-green' : 'badge-gray'}`}>{v ? '✓' : '⏳'}</span>
  },
  {
    key: 'url', label: 'Link', width: '60px',
    render: v => v ? <a href={v} target="_blank" rel="noreferrer" className="table-link">↗</a> : '—'
  },
];

export default function NewsPage() {
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const filter = search
        ? { headline: { _icontains: search } }
        : {};

      const [items, meta] = await Promise.all([
        directus.request(readItems('news', {
          filter,
          sort: ['-news_datetime'],
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
          fields: ['id', 'headline', 'source', 'url', 'news_datetime', 'importance', 'impact_score', 'sentiment', 'affected_assets', 'is_evaluated'],
        })),
        directus.request(readItems('news', {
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

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title">
          <Newspaper size={22} />
          <div>
            <h2>Haber Logları</h2>
            <p className="page-sub">Finnhub'dan çekilen ve AI tarafından değerlendirilen haberler</p>
          </div>
        </div>
        <div className="page-actions">
          <form onSubmit={handleSearch} className="search-form">
            <div className="search-input-wrap">
              <Search size={15} className="search-icon" />
              <input
                className="search-input"
                placeholder="Başlıkta ara..."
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
          <span className="stat-label">Toplam Haber</span>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={data}
        loading={loading}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        emptyMessage="Henüz haber kaydedilmedi."
      />
    </div>
  );
}
