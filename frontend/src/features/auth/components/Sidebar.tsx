import { useState, type RefObject } from 'react'
import { NavLink } from 'react-router'
import DoTogetherEmblem from '../../../components/DoTogetherEmblem'
import type { UserProfile } from '../repositories/auth'

const navigation = [
    { to: '/calendar', label: 'My Calendar', icon: 'calendar', managerOnly: false },
    { to: '/employee-schedules', label: 'Employee Schedules', icon: 'people', managerOnly: true },
] as const

function Icon({ name }: { name: 'calendar' | 'people' | 'bell' }) {
    const paths = {
        calendar: 'M4 5h16v15H4z M4 9h16 M8 3v4 M16 3v4',
        people: 'M16 21H3v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4z M21 20v-1a4 4 0 0 0-3-4 M13 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M16 5a3 3 0 0 1 0 6',
        bell: 'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20a2 2 0 0 0 4 0',
    }
    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d={paths[name]} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
}

type SidebarProps = {
    profile: UserProfile | null
    unreadCount: number | null
    profileError: boolean
    onRetryProfile: () => void
    onLogout: () => void
    notificationsOpen: boolean
    notificationTrigger: RefObject<HTMLButtonElement | null>
    onNotifications: () => void
}

function Sidebar({
    profile, unreadCount, profileError, onRetryProfile, onLogout,
    notificationsOpen, notificationTrigger, onNotifications,
}: SidebarProps) {
    const [collapsed, setCollapsed] = useState(() => window.matchMedia('(max-width: 680px)').matches)

    return (
        <aside className="user-sidebar" data-collapsed={collapsed} aria-label="DoTogether sidebar">
            <div className="sidebar-brand"><DoTogetherEmblem /><strong className="sidebar-label">DoTogether</strong></div>
            <button className="sidebar-collapse" type="button" aria-expanded={!collapsed}
                aria-controls="sidebar-profile" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(value => !value)}>
                <span aria-hidden="true">{collapsed ? '›' : '‹'}</span>
                <span className="sidebar-label">{collapsed ? 'Expand' : 'Collapse'}</span>
            </button>
            <div id="sidebar-profile" hidden={collapsed}>
                {profileError ? (
                    <>
                        <p role="status">Could not load your profile.</p>
                        <button type="button" onClick={onRetryProfile}>Retry profile</button>
                    </>
                ) : profile ? (
                    <div className="user-sidebar-profile">
                        <strong>{profile.name}</strong>
                        <span>{profile.email}</span>
                        <small>{profile.department} · {profile.position === 'manager' ? 'Manager' : 'Employee'}</small>
                    </div>
                ) : <p role="status">Loading your profile…</p>}
            </div>
            <nav aria-label="Main navigation">
                <NavLink to={navigation[0].to} end aria-label={navigation[0].label} title={navigation[0].label}>
                    <Icon name={navigation[0].icon} /><span className="sidebar-label">{navigation[0].label}</span>
                </NavLink>
                <button type="button" ref={notificationTrigger} onClick={onNotifications}
                    aria-label={unreadCount === null ? 'Notifications' : `Notifications, ${unreadCount} unread`}
                    aria-expanded={notificationsOpen} aria-controls={notificationsOpen ? 'notification-panel' : undefined}
                    data-calendar-preserve-selection title="Notifications">
                    <Icon name="bell" /><span className="sidebar-label">Notifications</span>
                    {unreadCount !== null && (
                        <span className="notification-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>
                    )}
                </button>
                {profile?.position === 'manager' && (
                    <NavLink to={navigation[1].to} end aria-label={navigation[1].label} title={navigation[1].label}>
                        <Icon name={navigation[1].icon} /><span className="sidebar-label">{navigation[1].label}</span>
                    </NavLink>
                )}
                {profile?.is_super_admin && (
                    <NavLink to="/admin" end aria-label="Admin" title="Admin">
                        <Icon name="people" /><span className="sidebar-label">Admin</span>
                    </NavLink>
                )}
            </nav>
            <button className="user-sidebar-logout" type="button" onClick={onLogout} aria-label="Log out" title="Log out">
                <span aria-hidden="true">↪</span> <span className="sidebar-label">Log out</span>
            </button>
        </aside>
    )
}

export default Sidebar
