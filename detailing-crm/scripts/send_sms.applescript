#!/usr/bin/osascript
-- Send one SMS via Messages (iPhone Continuity / SMS forwarding).
-- Args: phone_e164, message_file_path
-- Returns: "OK" or raises.

on readFile(posixPath)
	set src to (open for access POSIX file posixPath)
	set txt to (read src as «class utf8»)
	close access src
	return txt
end readFile

on run argv
	if (count of argv) < 2 then error "Usage: phone message_file"
	set phone to item 1 of argv as string
	set msgPath to item 2 of argv as string
	set msg to my readFile(msgPath)

	with timeout of 120 seconds
		tell application "Messages"
			-- Prefer SMS service (green bubbles via iPhone). Fall back to first available.
			set smsService to missing value
			try
				set smsService to 1st service whose service type = SMS
			end try
			if smsService is missing value then
				try
					set smsService to 1st account whose service type = SMS
				end try
			end if

			if smsService is missing value then
				-- macOS Ventura+ sometimes exposes services differently
				repeat with s in services
					try
						if (service type of s as string) contains "SMS" then
							set smsService to s
							exit repeat
						end if
					end try
				end repeat
			end if

			if smsService is missing value then
				error "No SMS service in Messages. Enable iPhone SMS Forwarding (Ustawienia → Wiadomości → Przekazywanie SMS)."
			end if

			set targetBuddy to buddy phone of smsService
			send msg to targetBuddy
		end tell
	end timeout
	return "OK"
end run
