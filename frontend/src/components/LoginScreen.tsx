import React, { useRef, useState } from "react";
import { useTradingStore } from "../store/tradingStore";

export const LoginScreen: React.FC = () => {
  const setAuthenticated = useTradingStore((s) => s.setAuthenticated);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const passInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (username.trim() === "marlonklug" && password === "patagucci") {
      setErrorMsg(null);
      setAuthenticated(true);
    } else {
      setErrorMsg("ACCESS DENIED");
      setPassword("");
      passInputRef.current?.focus();
    }
  };

  return (
    <div className="w-screen h-[100dvh] bg-black text-white flex items-center justify-center p-4 overflow-hidden select-none">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[320px] flex flex-col gap-4"
      >
        {errorMsg && (
          <div
            role="alert"
            className="px-2.5 py-1.5 bg-[#3B0A0A] border border-[#FF3333] text-[#FF3333] text-[13px] tracking-wider"
          >
            {errorMsg}
          </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] text-[#FF9900] tracking-wide">
            Username
          </span>
          <input
            type="text"
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            style={{ fontSize: "16px" }}
            className="w-full h-10 bg-black border border-[#262626] focus:border-[#FF9900] px-2.5 text-white outline-none"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] text-[#FF9900] tracking-wide">
            Password
          </span>
          <input
            ref={passInputRef}
            type="password"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            style={{ fontSize: "16px" }}
            className="w-full h-10 bg-black border border-[#262626] focus:border-[#FF9900] px-2.5 text-white outline-none"
          />
        </label>

        <button
          type="submit"
          className="mt-1 w-full h-10 bg-[#003B18] hover:bg-[#005222] active:bg-[#00FF66] active:text-black border border-[#00FF66] text-[#00FF66] text-[15px] tracking-widest cursor-pointer"
        >
          GO
        </button>
      </form>
    </div>
  );
};

export default LoginScreen;
