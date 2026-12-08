import { useState } from 'react'
import { NavLink } from 'react-router'
import type { UserProfile } from '../repositories/auth'

const navigation = [
    { to: '/calendar', label: 'My Calendar', shortLabel: 'Calendar', managerOnly: false },
    { to: '/notifications', label: 'Notifications', shortLabel: 'Inbox', managerOnly: false },
    { to: '/employee-schedules', label: 'Employee Schedules', shortLabel: 'Schedules', managerOnly: true },
]

type SidebarProps = {
    profile: UserProfile | null
    unreadCount: number | null
    profileError: boolean
    onRetryProfile: () => void
    onLogout: () => void
}

function Sidebar({ profile, unreadCount, profileError, onRetryProfile, onLogout }: SidebarProps) {
    const [collapsed, setCollapsed] = useState(false)

    return (
        <aside className="user-sidebar" data-collapsed={collapsed} aria-label="DoTogether sidebar">
            <strong>{collapsed ? <span aria-label="DoTogether">DT</span> : 'DoTogether'}</strong>
            <button
                type="button"
                aria-expanded={!collapsed}
                aria-controls="sidebar-profile"
                onClick={() => setCollapsed(value => !value)}
            >
                {collapsed ? 'Expand' : 'Collapse'}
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
                        <span>{profile.department}</span>
                        <span>{profile.position === 'manager' ? 'Manager' : 'Employee'}</span>
                    </div>
                ) : <p role="status">Loading your profile…</p>}
            </div>
            <nav aria-label="Main navigation">
                {navigation.filter(item => !item.managerOnly || profile?.position === 'manager').map(({ to, label, shortLabel }) => (
                    <NavLink key={to} to={to} end aria-label={to === '/notifications' && unreadCount !== null
                        ? `${label}, ${unreadCount} unread` : label}>
                        {collapsed ? shortLabel : label}
                        {to === '/notifications' && unreadCount !== null && (
                            <span className="notification-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>
                        )}
                    </NavLink>
                ))}
            </nav>
            <button className="user-sidebar-logout" type="button" onClick={onLogout}>Log out</button>
        </aside>
    )
}

export default Sidebar
