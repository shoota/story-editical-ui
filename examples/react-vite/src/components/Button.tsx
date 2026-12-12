import './components.css';

export interface ButtonProps {
  variant?: 'primary' | 'secondary';
  children: string;
  onClick?: () => void;
}

export function Button({ variant = 'primary', children, onClick }: ButtonProps) {
  return (
    <button type="button" className={`button button-${variant}`} onClick={onClick}>
      {children}
    </button>
  );
}
