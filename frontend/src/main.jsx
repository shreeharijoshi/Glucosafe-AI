// src/main.jsx
// This is the JavaScript entry point for the React app.
// It finds the <div id="root"> in index.html and "mounts" the App component inside it.

import React from 'react'
import ReactDOM from 'react-dom/client'

import App from './App.jsx'
import './index.css'

// ReactDOM.createRoot finds our root div and starts rendering React inside it
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
