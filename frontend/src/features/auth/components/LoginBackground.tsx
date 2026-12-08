export default function LoginBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div
        className="
          absolute -top-[22%] -right-[20%]
          h-[65rem] w-[65rem] rounded-full
          bg-[radial-gradient(circle,rgba(96,165,250,0.25),transparent_65%)]
          dark:bg-[radial-gradient(circle,rgba(37,99,235,0.18),transparent_65%)]
        "
      />

      <div
        className="
          absolute -bottom-[35%] -left-[25%]
          h-[65rem] w-[65rem] rounded-full
          bg-[radial-gradient(circle,rgba(45,212,191,0.22),transparent_65%)]
          dark:bg-[radial-gradient(circle,rgba(20,184,166,0.13),transparent_65%)]
        "
      />

      <div
        className="
          absolute inset-0
          bg-[linear-gradient(135deg,rgba(255,255,255,0.6),transparent_55%)]
          dark:bg-[linear-gradient(135deg,rgba(15,23,42,0.3),transparent_55%)]
        "
      />
    </div>
  )
}
