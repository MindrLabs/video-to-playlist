import type { ButtonHTMLAttributes } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant: 'primary' | 'outline'
}

export function Button({ variant, className, type = 'button', ...rest }: ButtonProps) {
  const classes = className ? `button button-${variant} ${className}` : `button button-${variant}`

  return <button {...rest} type={type} className={classes} />
}
