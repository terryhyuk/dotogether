import { useEffect } from 'react'
import { BrowserRouter, Navigate, Routes, Route } from 'react-router'
import CalendarRoute from './features/auth/views/CalendarRoute'
import AuthLayout from './features/auth/views/AuthLayout'
import AuthenticatedLayout from './features/auth/views/AuthenticatedLayout'
import EmployeeSchedules from './features/calendar/views/EmployeeSchedules'
import { removeLegacyToken } from './features/auth/repositories/auth'
import Login from './features/auth/views/Login'
import Register from './features/auth/views/Register'
import Admin from './features/admin/Admin'

function App() {
    useEffect(removeLegacyToken, [])

    return (
        <BrowserRouter>
            <Routes>
                <Route element={<AuthLayout />}>
                    <Route path="/" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                </Route>
                <Route element={<AuthenticatedLayout />}>
                    <Route path="/notifications" element={<Navigate to="/calendar" state={{ openNotifications: true }} replace />} />
                    <Route path="/calendar" element={<CalendarRoute />} />
                    <Route path="/admin" element={<Admin />} />
                    <Route path="/employee-schedules" element={<EmployeeSchedules />} />
                </Route>
            </Routes>
        </BrowserRouter>
    )
}

export default App
