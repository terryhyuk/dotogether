import { useEffect } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import CalendarRoute from './features/auth/views/CalendarRoute'
import { removeLegacyToken } from './features/auth/repositories/auth'
import Login from './features/auth/views/Login'
import Register from './features/auth/views/Register'

function App() {
    useEffect(removeLegacyToken, [])

    return (
        <BrowserRouter>
            <Routes>
                <Route path="/" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/calendar" element={<CalendarRoute />} />
            </Routes>
        </BrowserRouter>
    )
}

export default App
