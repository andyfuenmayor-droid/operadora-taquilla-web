import React from 'react';

interface SplitAmountProps {
  formatted: string;
  integerClassName?: string;
  decimalClassName?: string;
}

/**
 * Renderiza un monto ya formateado dividiendo la parte entera de los decimales (ej. .10)
 * para lograr jerarquía visual bancaria en tarjetas Hero.
 */
export const SplitAmount: React.FC<SplitAmountProps> = ({
  formatted,
  integerClassName = 'text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight',
  decimalClassName = 'text-xl sm:text-2xl font-semibold font-mono tabular-nums opacity-60',
}) => {
  const match = formatted.match(/^(.*?)(\.\d{1,2})(.*)$/);
  if (!match) {
    return <span className={integerClassName}>{formatted}</span>;
  }

  const [, prefixAndInt, decimals, suffix] = match;

  return (
    <span className="inline-flex items-baseline font-mono tabular-nums tracking-tight">
      <span className={integerClassName}>{prefixAndInt}</span>
      <span className={decimalClassName}>{decimals}</span>
      {suffix && <span className={`${decimalClassName} ml-1`}>{suffix}</span>}
    </span>
  );
};
