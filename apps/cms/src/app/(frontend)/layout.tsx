import React from 'react'

export const metadata = {
  title: 'Luken CMS',
  description: 'Payload CMS for Luken Digital',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif' }}>{children}</body>
    </html>
  )
}
