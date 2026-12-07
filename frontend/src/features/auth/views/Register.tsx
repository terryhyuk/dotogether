import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import '../../../App.css'
import { register, RegistrationError, type RegistrationData } from '../repositories/auth'

const emailPattern = /^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/

const fields = [
    { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', maxLength: 255 },
    { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password' },
    { name: 'confirmPassword', label: 'Confirm Password', type: 'password', autoComplete: 'new-password' },
    { name: 'name', label: 'Name', type: 'text', autoComplete: 'name', maxLength: 100 },
] as const

const departments = ['Dev', 'Design', 'Sales', 'Marketing', 'HR', 'Finance', 'Operations', 'Other'] as const

type FieldName = keyof RegistrationData | 'confirmPassword'

function Register() {
    const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({})
    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isRegistered, setIsRegistered] = useState(false)
    const submitting = useRef(false)

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (submitting.current) return

        const formData = new FormData(event.currentTarget)
        const email = String(formData.get('email') ?? '').trim()
        const password = String(formData.get('password') ?? '')
        const confirmPassword = String(formData.get('confirmPassword') ?? '')
        const name = String(formData.get('name') ?? '').trim()
        const department = String(formData.get('department') ?? '')
        const position = formData.get('position')
        const errors: Partial<Record<FieldName, string>> = {}

        if (!emailPattern.test(email) || email.length > 255) {
            errors.email = 'Enter a valid email address.'
        }
        if (!password.trim()) errors.password = 'Enter your password.'
        if (!confirmPassword) {
            errors.confirmPassword = 'Confirm your password.'
        } else if (password !== confirmPassword) {
            errors.confirmPassword = 'Passwords do not match.'
        }
        if (!name || name.length > 100) errors.name = 'Enter a name of up to 100 characters.'
        if (!departments.some(option => option === department)) {
            errors.department = 'Select your department.'
        }
        if (position !== 'employee' && position !== 'manager') {
            errors.position = 'Select your organizational position.'
        }

        setFieldErrors(errors)
        setError('')
        if (Object.keys(errors).length || (position !== 'employee' && position !== 'manager')) return

        submitting.current = true
        setIsSubmitting(true)
        try {
            await register({ email, password, name, department, position })
            setIsRegistered(true)
        } catch (failure) {
            if (failure instanceof RegistrationError) {
                setError(failure.message)
                const invalidFields: Partial<Record<FieldName, string>> = {}
                for (const field of [...fields.map(({ name }) => name), 'department', 'position'] as const) {
                    if (failure.invalidFields.includes(field)) invalidFields[field] = 'Check this field.'
                }
                setFieldErrors(invalidFields)
            } else {
                setError('Could not confirm registration. Try signing in before submitting again.')
            }
        } finally {
            submitting.current = false
            setIsSubmitting(false)
        }
    }

    return (
        <main className="registration">
            <h1>Create an account</h1>
            {isRegistered ? (
                <p role="status">Your account is ready. <Link to="/">Sign in</Link></p>
            ) : (
                <>
                    <form onSubmit={handleSubmit} noValidate>
                        <fieldset disabled={isSubmitting}>
                            {fields.map(({ label, ...input }) => (
                                <div key={input.name}>
                                    <label htmlFor={input.name}>{label}</label>
                                    <input
                                        {...input}
                                        id={input.name}
                                        required
                                        aria-invalid={Boolean(fieldErrors[input.name])}
                                        aria-describedby={fieldErrors[input.name] ? `${input.name}-error` : undefined}
                                    />
                                    {fieldErrors[input.name] && (
                                        <p id={`${input.name}-error`} className="registration-error" role="alert">
                                            {fieldErrors[input.name]}
                                        </p>
                                    )}
                                </div>
                            ))}
                            <div>
                                <label htmlFor="department">Department</label>
                                <select
                                    id="department"
                                    name="department"
                                    autoComplete="organization"
                                    defaultValue=""
                                    required
                                    aria-invalid={Boolean(fieldErrors.department)}
                                    aria-describedby={fieldErrors.department ? 'department-error' : undefined}
                                >
                                    <option value="" disabled>Select your department</option>
                                    {departments.map(department => (
                                        <option key={department} value={department}>{department}</option>
                                    ))}
                                </select>
                                {fieldErrors.department && (
                                    <p id="department-error" className="registration-error" role="alert">{fieldErrors.department}</p>
                                )}
                            </div>
                            <div>
                                <label htmlFor="position">Organizational position</label>
                                <select
                                    id="position"
                                    name="position"
                                    defaultValue=""
                                    required
                                    aria-invalid={Boolean(fieldErrors.position)}
                                    aria-describedby={fieldErrors.position ? 'position-error' : undefined}
                                >
                                    <option value="" disabled>Select a position</option>
                                    <option value="employee">Employee</option>
                                    <option value="manager">Manager</option>
                                </select>
                                {fieldErrors.position && (
                                    <p id="position-error" className="registration-error" role="alert">{fieldErrors.position}</p>
                                )}
                            </div>
                            <button type="submit">{isSubmitting ? 'Creating account…' : 'Create account'}</button>
                        </fieldset>
                        {error && <p className="registration-error" role="alert">{error}</p>}
                    </form>
                    <p><Link to="/">Back to sign in</Link></p>
                </>
            )}
        </main>
    )
}

export default Register
