import { Outlet } from "react-router-dom";

// The centred column most pages sit in. It is a pathless layout route in
// App.jsx: a page declared under it keeps the column, and a page declared
// outside it (a ruled sheet such as Progress) fills the content area edge to
// edge.
export default function ColumnPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <Outlet />
    </div>
  );
}
