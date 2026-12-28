-- The built-in agent ("pi") is gone: everything it ran moves to the runtime
-- bound as "runtime".
-- Applied at every launch, where it matches nothing once done. Transcripts are imported
-- first, in Store::retire_builtin_agent.
UPDATE automations SET backend = :runtime , cli_model = '', cli_effort = '' WHERE backend = 'pi';
UPDATE owners SET backend = :runtime , cli_model = '', cli_effort = '' WHERE backend = 'pi';
UPDATE conversations
   SET backend = :runtime , session_file = '', cli_model = '', cli_effort = '', pending_fork = ''
 WHERE backend = 'pi';
