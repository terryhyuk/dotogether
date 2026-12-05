import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Calendar from './features/calendar/views/Calendar'
import Login from './features/auth/views/Login'
import Register from './features/auth/views/Register'

function App() {
    return (
        <BrowserRouter>
            <Routes>
                <Route path="/" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/calendar" element={<Calendar />} />
            </Routes>
        </BrowserRouter>
    )
}

export default App
