import React, { useLayoutEffect, useRef } from 'react';

// Zone de texte dont la hauteur suit le texte : le nom d'un produit reste lisible en entier,
// sans barre de défilement dans la case.
const AutoGrowTextarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className = '', value, ...props }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);
  return <textarea ref={ref} rows={1} value={value} className={`resize-none overflow-hidden ${className}`} {...props} />;
};

export default AutoGrowTextarea;
