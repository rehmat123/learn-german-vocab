import { Route, Routes, useLocation } from "react-router-dom";
import BottomNav from "./components/BottomNav";
import TopNav from "./components/TopNav";
import { AuthBoundary, RequireAuth } from "./auth";
import Home from "./pages/Home";
import Session from "./pages/Session";
import Words from "./pages/Words";
import AddWord from "./pages/AddWord";
import Settings from "./pages/Settings";
import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";

const PUBLIC_PATHS = ["/login", "/register", "/forgot-password", "/reset-password"];

export default function App() {
  const { pathname } = useLocation();
  const inSession = pathname.startsWith("/session");
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const showNav = !inSession && !isPublic;

  return (
    <div className="flex min-h-dvh flex-col">
      <AuthBoundary />
      {showNav && <TopNav />}
      <main
        className={`mx-auto w-full max-w-md min-w-0 flex-1 px-4 pt-4 md:max-w-3xl md:px-8 md:pt-6 lg:max-w-6xl lg:pt-8 ${
          showNav ? "pb-24 lg:pb-12" : "pb-6"
        }`}
      >
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route element={<RequireAuth />}>
            <Route path="/" element={<Home />} />
            <Route path="/session" element={<Session />} />
            <Route path="/words" element={<Words />} />
            <Route path="/words/new" element={<AddWord />} />
            <Route path="/words/:id/edit" element={<AddWord />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </main>
      {showNav && <BottomNav />}
    </div>
  );
}
