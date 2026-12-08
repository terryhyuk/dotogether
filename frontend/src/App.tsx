import { useEffect } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router'
import CalendarRoute from './features/auth/views/CalendarRoute'
import AuthenticatedLayout from './features/auth/views/AuthenticatedLayout'
import EmployeeSchedules from './features/calendar/views/EmployeeSchedules'
import { removeLegacyToken } from './features/auth/repositories/auth'
import Login from './features/auth/views/Login'
import Notifications from './features/notifications/views/Notifications'
import Register from './features/auth/views/Register'

function App() {
    useEffect(removeLegacyToken, [])

    return (
        <BrowserRouter>
            <Routes>
                <Route path="/" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route element={<AuthenticatedLayout />}>
                    <Route path="/notifications" element={<Notifications />} />
                    <Route path="/calendar" element={<CalendarRoute />} />
                    <Route path="/employee-schedules" element={<EmployeeSchedules />} />
                </Route>
            </Routes>
        </BrowserRouter>
    )
}

export default App
