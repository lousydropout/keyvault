import App from "@/App.tsx";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Footer } from "@/components/footer.tsx";
import { Header } from "@/components/header.tsx";
import "@/index.css";
import "@/wallet.css";
import { Web3ModalProvider } from "@/provider.tsx";
import UpdatePublicKey from "@/UpdatePublicKey.tsx";
import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, redirectDocument, RouterProvider } from "react-router-dom";

// Global async error handler for unhandled promise rejections
window.addEventListener("unhandledrejection", (e) => {
  console.error("Unhandled Promise Rejection:", e.reason);
});

const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
  },
  {
    path: "/updatePublicKey",
    element: <UpdatePublicKey />,
  },
  {
    path: "/terms",
    loader: () => redirectDocument("https://www.blockchainkeyvault.com/terms"),
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Web3ModalProvider>
        <ErrorBoundary>
          <div className="wallet-shell">
            <Header />
            <ErrorBoundary>
              <main className="wrap">
                <RouterProvider router={router} />
              </main>
            </ErrorBoundary>
            <Footer />
          </div>
        </ErrorBoundary>
      </Web3ModalProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
