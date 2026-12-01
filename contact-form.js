import { supabase } from "./supabase-client.js";

const form = document.querySelector("#contact-form");
const status = form.querySelector(".form-status");
const submitButton = form.querySelector('button[type="submit"]');

function setFormStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  if (!supabase) {
    setFormStatus("Messaging is not configured right now. Please try again later.", true);
    return;
  }

  const formData = new FormData(form);
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim();
  const message = String(formData.get("message") || "").trim();
  if (!name || !email || !message) {
    setFormStatus("Please complete all fields before sending.", true);
    return;
  }

  submitButton.disabled = true;
  setFormStatus("Sending your message…");
  try {
    const { error } = await supabase.from("contact_messages").insert({ name, email, message });
    if (error) throw error;
    form.reset();
    setFormStatus("Thanks for reaching out. Your message has been sent to our team.");
  } catch (error) {
    console.error("Unable to submit the contact message.", error);
    setFormStatus("We couldn’t send your message. Please try again in a moment.", true);
  } finally {
    submitButton.disabled = false;
  }
});
