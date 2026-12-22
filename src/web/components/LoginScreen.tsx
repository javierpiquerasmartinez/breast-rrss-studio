import { useState, type FormEvent } from 'react';
import { isSupabaseConfigured, supabase } from '../supabase.js';

export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;

    setError(null);
    setIsSubmitting(true);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) {
        setError('Credenciales incorrectas. Comprueba tu email y contraseña.');
      }
    } catch {
      setError('No se pudo conectar con el servicio de autenticación.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background: 'var(--bg-canvas, #f6f7f9)',
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: '400px',
          background: 'var(--bg-surface, #ffffff)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '16px',
          padding: '32px',
          boxShadow: '0 12px 32px rgba(15, 23, 42, 0.06)',
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: '12px',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: 'var(--text-muted, #64748b)',
            fontWeight: 600,
          }}
        >
          Breast RRSS Studio
        </p>
        <h1 style={{ margin: '8px 0 8px', fontSize: '22px' }}>Acceso privado al estudio</h1>
        <p style={{ margin: '0 0 24px', fontSize: '14px', color: 'var(--text-muted, #64748b)' }}>
          Inicia sesión con tu cuenta autorizada para sincronizar tus Piezas, Guiones y vídeos desde
          cualquier ordenador.
        </p>

        {!isSupabaseConfigured ? (
          <p className="form-error" role="alert">
            Faltan las variables <code>VITE_SUPABASE_URL</code> y{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> en la configuración de despliegue.
          </p>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '16px' }}>
            <label style={{ display: 'grid', gap: '6px', fontSize: '14px', fontWeight: 500 }}>
              Email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="doctora@ejemplo.com"
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle, #cbd5e1)',
                  fontSize: '14px',
                }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '14px', fontWeight: 500 }}>
              Contraseña
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle, #cbd5e1)',
                  fontSize: '14px',
                }}
              />
            </label>

            {error && (
              <p className="form-error" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            )}

            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting}
              style={{ width: '100%', padding: '10px 16px' }}
            >
              {isSubmitting ? 'Entrando…' : 'Iniciar sesión'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
