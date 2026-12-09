const API_URL = import.meta.env.DEV || import.meta.env.MODE === 'test'
    ? 'http://localhost:8000'
    : import.meta.env.VITE_API_BASE_URL

export default API_URL
