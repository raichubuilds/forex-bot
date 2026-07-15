import { NavLink } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  TrendingUp, Newspaper, BarChart2, Zap,
  LogOut, User
} from 'lucide-react';

const navItems = [
  { to: '/news', icon: Newspaper, label: 'Haber Logları' },
  { to: '/indicators', icon: BarChart2, label: 'İndikatör Logları' },
  { to: '/trades', icon: Zap, label: 'Karar & İşlem Logları' },
];

export default function Sidebar() {
  const { user, signOut } = useAuth();

  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <div className="logo-icon-sm">
          <TrendingUp size={20} />
        </div>
        <span className="sidebar-brand">ForexBot</span>
      </div>

      <nav className="sidebar-nav">
        {navItems.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `sidebar-link ${isActive ? 'active' : ''}`
            }
          >
            <Icon size={18} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-user">
          <div className="user-avatar">
            <User size={16} />
          </div>
          <div className="user-info">
            <span className="user-name">{user?.first_name || user?.email || 'Admin'}</span>
            <span className="user-role">Yönetici</span>
          </div>
        </div>
        <button className="btn-logout" onClick={signOut} title="Çıkış Yap">
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );
}
