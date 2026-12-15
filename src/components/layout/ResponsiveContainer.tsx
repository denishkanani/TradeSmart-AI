import React from 'react';

export interface ResponsiveContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  maxWidth?: 'lg' | 'xl' | '2xl' | 'full';
}

const WIDTH_CLASSES: Record<NonNullable<ResponsiveContainerProps['maxWidth']>, string> = {
  lg: 'max-w-5xl',
  xl: 'max-w-7xl',
  '2xl': 'max-w-[1600px]',
  full: 'max-w-full',
};

export function ResponsiveContainer({
  maxWidth = '2xl',
  className = '',
  children,
  ...props
}: ResponsiveContainerProps) {
  return (
    <div
      className={`mx-auto w-full px-4 sm:px-6 lg:px-8 ${WIDTH_CLASSES[maxWidth]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
