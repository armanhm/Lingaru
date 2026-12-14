import { Outlet } from "react-router-dom";

// The padded column most pages sit in, inside the page sheet their Surface
// draws (shell/Surface.jsx), which also sets the width. It is a pathless
// layout route in App.jsx: a page declared under it gets the padding, and a
// page declared outside it fills the sheet edge to edge.
export default function ColumnPage() {
  return (
    <div data-column="" className="px-4 sm:px-6 lg:px-8 py-8">
      <Outlet />
    </div>
  );
}
